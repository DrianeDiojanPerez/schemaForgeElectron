import type { XYPosition } from "@xyflow/react";

import type { ErdDiagram, ErdEdge, ErdNode, ErdTableNode } from "../types/erd";
import { stripHandleSide } from "./foreign-keys";
import { TABLE_NODE_ROW_HEIGHT, TABLE_NODE_WIDTH } from "./node-dimensions";
import { isTableNode } from "./node-guards";

const GAP = 120;
const ROW_GAP = 60;
const COLUMNS = 3;

const key = (name: string) => name.toLowerCase();

const link = (edge: ErdEdge, source = edge.source, target = edge.target) =>
	`${source}/${stripHandleSide(edge.sourceHandle ?? "")}>${target}/${stripHandleSide(edge.targetHandle ?? "")}`;

const width = (table: ErdTableNode) => table.measured?.width ?? TABLE_NODE_WIDTH;

// A table not drawn yet has no size, so its height is guessed from its
// rows, with two more for the header and the add-column row.
const height = (table: ErdTableNode) =>
	table.measured?.height ?? (table.data.columns.length + 2) * TABLE_NODE_ROW_HEIGHT;

/** Where new tables start: clear of everything to the right, level with the top. */
export function anchorFor(nodes: ErdNode[]): XYPosition {
	const tables = nodes.filter(isTableNode);

	if (tables.length === 0) return { x: 0, y: 0 };

	return {
		x: Math.max(...tables.map((table) => table.position.x + width(table))) + GAP,
		y: Math.min(...tables.map((table) => table.position.y)),
	};
}

/**
 * Adds a drawn schema to the tables already on the canvas.
 *
 * Tables are matched by name. One already there keeps its place and every
 * column it has, and only gains what it lacks, so nothing the user made is
 * changed or lost. The new tables stack in columns from the anchor, each
 * under the shortest one. Adding a longer version of the same drawing later
 * only adds what is new, which is what lets tables land one at a time while
 * the AI is still writing.
 */
export function addDiagram(
	nodes: ErdNode[],
	edges: ErdEdge[],
	drawn: ErdDiagram,
	anchor: XYPosition = anchorFor(nodes),
): { nodes: ErdNode[]; edges: ErdEdge[] } {
	const tables = nodes.filter(isTableNode);
	const byName = new Map(tables.map((table) => [key(table.data.name), table]));

	const nodeIds = new Map<string, string>();
	const columnIds = new Map<string, string>();
	const grown = new Map<string, ErdTableNode>();
	const added: ErdTableNode[] = [];
	let number = Math.max(0, ...tables.map((table) => table.data.id));

	const place = (): XYPosition => {
		const spots = Array.from({ length: COLUMNS }, (_, column) => {
			const x = anchor.x + column * (TABLE_NODE_WIDTH + GAP);
			const stacked = [...tables, ...added].filter(
				(table) => Math.abs(table.position.x - x) < 1 && table.position.y >= anchor.y - 1,
			);

			return {
				x,
				y: Math.max(
					anchor.y,
					...stacked.map((table) => table.position.y + height(table) + ROW_GAP),
				),
			};
		});

		return spots.reduce((best, spot) => (spot.y < best.y ? spot : best));
	};

	for (const table of drawn.nodes.filter(isTableNode)) {
		const kept = byName.get(key(table.data.name));

		if (!kept) {
			number += 1;
			nodeIds.set(table.id, table.id);
			added.push({ ...table, position: place(), data: { ...table.data, id: number } });
			continue;
		}

		nodeIds.set(table.id, kept.id);

		let changed = false;
		const columns = kept.data.columns.map((mine) => {
			const theirs = table.data.columns.find((column) => key(column.name) === key(mine.name));

			if (mine.description || !theirs?.description) return mine;

			changed = true;
			return { ...mine, description: theirs.description };
		});

		for (const column of table.data.columns) {
			const same = kept.data.columns.find((mine) => key(mine.name) === key(column.name));

			columnIds.set(column.id, same?.id ?? column.id);
			if (!same) columns.push(column);
		}

		const description = kept.data.description || table.data.description;

		if (
			changed ||
			columns.length > kept.data.columns.length ||
			description !== kept.data.description
		) {
			grown.set(kept.id, { ...kept, data: { ...kept.data, columns, description } });
		}
	}

	const handle = (drawnHandle: string | null | undefined, side: string) => {
		const column = stripHandleSide(drawnHandle ?? "");

		return `${columnIds.get(column) ?? column}-${side}`;
	};

	const linked = new Set(edges.map((edge) => link(edge)));
	const joined: ErdEdge[] = [];

	for (const edge of drawn.edges) {
		const next: ErdEdge = {
			...edge,
			source: nodeIds.get(edge.source) ?? edge.source,
			sourceHandle: handle(edge.sourceHandle, "right"),
			target: nodeIds.get(edge.target) ?? edge.target,
			targetHandle: handle(edge.targetHandle, "left"),
		};

		if (linked.has(link(next))) continue;

		linked.add(link(next));
		joined.push(next);
	}

	return {
		nodes: [...nodes.map((node) => grown.get(node.id) ?? node), ...added],
		edges: [...edges, ...joined],
	};
}
