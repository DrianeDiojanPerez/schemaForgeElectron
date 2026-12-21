import { describe, expect, it } from "vitest";

import { spread } from "./lib/line-lanes";
import type { Run } from "./lib/line-lanes";

const upright = (at: number, from: number, to: number, ...ends: string[]): Run[] => [
	{ part: "both", at, from, to, ends },
];

describe("lines that would be drawn along the same stretch", () => {
	it("are set a lane apart about the place they shared", () => {
		const shifts = spread(
			new Map([
				["a", upright(100, 0, 200, "a1", "a2")],
				["b", upright(100, 50, 300, "b1", "b2")],
			]),
		);

		expect(shifts.get("a")).toEqual({ first: -7, second: -7, cross: 0 });
		expect(shifts.get("b")).toEqual({ first: 7, second: 7, cross: 0 });
	});

	it("stay together when they leave the same row", () => {
		const shifts = spread(
			new Map([
				["a", upright(100, 0, 200, "row", "a2")],
				["b", upright(100, 0, 300, "row", "b2")],
			]),
		);

		expect(shifts.size).toBe(0);
	});

	it("move a branching pair as one when a third line is in its place", () => {
		const shifts = spread(
			new Map([
				["a", upright(100, 0, 200, "row", "a2")],
				["b", upright(100, 0, 300, "row", "b2")],
				["c", upright(104, 20, 250, "c1", "c2")],
			]),
		);

		expect(shifts.get("a")?.first).toBe(shifts.get("b")?.first);
		expect(100 + shifts.get("a")!.first).toBe(104 + shifts.get("c")!.first - 14);
	});

	it("are left alone when they only pass end to end", () => {
		const shifts = spread(
			new Map([
				["a", upright(100, 0, 200, "a1", "a2")],
				["b", upright(100, 200, 400, "b1", "b2")],
			]),
		);

		expect(shifts.size).toBe(0);
	});

	it("part a crossing from another crossing and not from a vertical", () => {
		const shifts = spread(
			new Map<string, Run[]>([
				["a", [{ part: "cross", at: 50, from: 0, to: 200, ends: [] }]],
				["b", [{ part: "cross", at: 50, from: 100, to: 300, ends: [] }]],
				["c", upright(50, 0, 200, "c1", "c2")],
			]),
		);

		expect(shifts.get("a")).toEqual({ first: 0, second: 0, cross: -7 });
		expect(shifts.get("b")).toEqual({ first: 0, second: 0, cross: 7 });
		expect(shifts.has("c")).toBe(false);
	});
});
