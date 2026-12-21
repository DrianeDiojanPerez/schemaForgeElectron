import { useLayoutEffect, useSyncExternalStore } from "react";

import { LANE } from "./edge-lines";
import type { Ends, Route, Shift } from "./edge-lines";

/**
 * One straight stretch of a line that can move aside: a vertical at `at`
 * running from `from` to `to`, or the crossing the other way round. `ends`
 * are the rows it leaves from or arrives at.
 */
export type Run = {
	part: "first" | "second" | "both" | "cross";
	at: number;
	from: number;
	to: number;
	ends: string[];
};

const STILL: Shift = { first: 0, second: 0, cross: 0 };

// Two runs sharing less than a corner's worth are only passing each other.
const SHARED = 6;

/** The stretches of a route that another line could end up drawn over. */
export function runsOf(route: Route, ends: Ends): Run[] {
	const { firstX, secondX, crossY } = route;
	const source = `${ends.sourceX},${ends.sourceY}`;
	const target = `${ends.targetX},${ends.targetY}`;

	if (firstX === secondX) {
		return [
			{ part: "both", at: firstX, from: ends.sourceY, to: ends.targetY, ends: [source, target] },
		];
	}

	return [
		{ part: "first", at: firstX, from: ends.sourceY, to: crossY, ends: [source] },
		{ part: "second", at: secondX, from: crossY, to: ends.targetY, ends: [target] },
		{ part: "cross", at: crossY, from: firstX, to: secondX, ends: [] },
	];
}

type Placed = Run & { id: string; group: number };

function overlap(a: Run, b: Run): number {
	return (
		Math.min(Math.max(a.from, a.to), Math.max(b.from, b.to)) -
		Math.max(Math.min(a.from, a.to), Math.min(b.from, b.to))
	);
}

/**
 * How far each line's runs move so that no two lines are drawn along the
 * same stretch. Runs that would lie within a lane of each other are set a
 * lane apart about the place they shared. Lines out of the same row stay
 * together, since they read as one line that branches.
 */
export function spread(lines: Map<string, Run[]>): Map<string, Shift> {
	const shifts = new Map<string, Shift>();
	const runs: Placed[] = [];

	for (const [id, each] of lines) {
		for (const run of each) {
			if (Math.abs(run.to - run.from) >= SHARED) runs.push({ ...run, id, group: runs.length });
		}
	}

	const groupOf = (index: number): number => {
		while (runs[index].group !== index) index = runs[index].group;

		return index;
	};
	const join = (a: number, b: number) => {
		runs[groupOf(a)].group = groupOf(b);
	};
	const pairs = (visit: (a: number, b: number) => void) => {
		for (let a = 0; a < runs.length; a++) {
			for (let b = a + 1; b < runs.length; b++) {
				const upright = runs[a].part !== "cross";

				if (runs[a].id === runs[b].id || upright !== (runs[b].part !== "cross")) continue;
				if (Math.abs(runs[a].at - runs[b].at) >= LANE) continue;
				if (overlap(runs[a], runs[b]) < SHARED) continue;

				visit(a, b);
			}
		}
	};
	const branches = (a: number, b: number) =>
		runs[a].at === runs[b].at && runs[a].ends.some((end) => runs[b].ends.includes(end));

	pairs((a, b) => {
		if (branches(a, b)) join(a, b);
	});

	const bundles = runs.map((_, index) => groupOf(index));
	const crowded = new Set<number>();

	pairs((a, b) => {
		if (bundles[a] === bundles[b]) return;

		join(a, b);
		crowded.add(a).add(b);
	});

	const crowds = new Map<number, number[]>();

	for (const index of crowded) {
		const crowd = groupOf(index);

		crowds.set(crowd, [...(crowds.get(crowd) ?? []), index]);
	}

	for (const crowd of crowds.values()) {
		const members = new Map<number, number[]>();

		for (const index of runs.keys()) {
			if (groupOf(index) !== groupOf(crowd[0])) continue;

			members.set(bundles[index], [...(members.get(bundles[index]) ?? []), index]);
		}

		const order = [...members.values()].map((bundle) => ({
			bundle,
			at: bundle.reduce((sum, index) => sum + runs[index].at, 0) / bundle.length,
			first: bundle.reduce(
				(least, index) => (runs[index].id < least ? runs[index].id : least),
				runs[bundle[0]].id,
			),
		}));

		order.sort((a, b) => a.at - b.at || (a.first < b.first ? -1 : 1));

		const centre = order.reduce((sum, each) => sum + each.at, 0) / order.length;

		order.forEach(({ bundle }, slot) => {
			const place = centre + (slot - (order.length - 1) / 2) * LANE;

			for (const index of bundle) {
				const { id, part, at } = runs[index];
				const shift = { ...(shifts.get(id) ?? STILL) };
				const by = place - at;

				if (part === "cross") shift.cross = by;
				if (part === "first" || part === "both") shift.first = by;
				if (part === "second" || part === "both") shift.second = by;

				shifts.set(id, shift);
			}
		});
	}

	return shifts;
}

const drawn = new Map<string, Run[]>();
const listeners = new Map<string, () => void>();
let shifts = new Map<string, Shift>();
let waiting = false;

// Every line reports in the same pass, so the lanes are worked out once
// after the last of them rather than once for each.
function settle() {
	if (waiting) return;
	waiting = true;

	queueMicrotask(() => {
		waiting = false;

		const before = shifts;
		shifts = spread(drawn);

		for (const [id, listener] of listeners) {
			const was = before.get(id) ?? STILL;
			const now = shifts.get(id) ?? STILL;

			if (was.first === now.first && was.second === now.second && was.cross === now.cross) {
				if (before.has(id)) shifts.set(id, was);
				continue;
			}

			listener();
		}
	});
}

/**
 * How far this line moves aside for the others. Pass the runs it would
 * draw left alone, or nothing for a line that stays where it was put.
 */
export function useLineShift(id: string, runs: Run[] | undefined): Shift {
	useLayoutEffect(() => {
		if (runs) drawn.set(id, runs);
		else drawn.delete(id);
		settle();
	}, [id, runs]);

	useLayoutEffect(
		() => () => {
			drawn.delete(id);
			settle();
		},
		[id],
	);

	return useSyncExternalStore(
		(listener) => {
			listeners.set(id, listener);

			return () => {
				listeners.delete(id);
			};
		},
		() => (runs ? (shifts.get(id) ?? STILL) : STILL),
	);
}
