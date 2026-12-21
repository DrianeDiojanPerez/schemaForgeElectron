import type { ErdEdge, ErdNode, ErdTableNode } from "../types/erd";
import { TABLE_NODE_ROW_HEIGHT, TABLE_NODE_WIDTH } from "./node-dimensions";
import { isTableNode } from "./node-guards";

// Wide enough for a dozen lines to run side by side between two columns.
const COLUMN_GAP = 220;
const ROW_GAP = 80;
const GROUP_GAP = 160;

const width = (table: ErdTableNode) => table.measured?.width ?? TABLE_NODE_WIDTH;

// A table not drawn yet has no size, so its height is guessed from its
// rows, with two more for the header and the add-column row.
const height = (table: ErdTableNode) =>
	table.measured?.height ?? (table.data.columns.length + 2) * TABLE_NODE_ROW_HEIGHT;

const stacked = (column: ErdTableNode[]) =>
	column.reduce((sum, table) => sum + height(table), 0) + (column.length - 1) * ROW_GAP;

type Links = Map<string, Set<string>>;

/** The tables in columns by how many steps they are from `root`. */
function columnsFrom(root: ErdTableNode, group: ErdTableNode[], links: Links): ErdTableNode[][] {
	const byId = new Map(group.map((table) => [table.id, table]));
	const seen = new Set([root.id]);
	const columns = [[root]];

	for (let last = columns[0]; last.length > 0;) {
		const next: ErdTableNode[] = [];

		for (const table of last) {
			for (const id of links.get(table.id) ?? []) {
				if (seen.has(id)) continue;

				seen.add(id);
				next.push(byId.get(id)!);
			}
		}

		if (next.length > 0) columns.push(next);
		last = next;
	}

	return columns;
}

/**
 * Lays the tables out so that no line has to pass behind a table.
 *
 * A line is drawn knowing only the two tables it joins, so it stays clear
 * of the others only when those two are in the same column or in columns
 * side by side: the line then runs in the gap between columns, where no
 * table is. Counting columns as steps from one starting table gives exactly
 * that, whatever the relationships are. Every table is tried as the start,
 * and the one that leaves the fewest pairs sharing a column wins, since a
 * line between neighbours across the gap is the easiest kind to follow.
 *
 * Inside a column a table sits near the ones it is joined to, which keeps
 * the lines short. Groups with nothing between them are stacked, tables
 * with no relationship go in a row underneath, and the block keeps the top
 * left corner it had.
 */
export function arrange(nodes: ErdNode[], edges: ErdEdge[]): ErdNode[] {
	const tables = nodes.filter(isTableNode);
	const byId = new Map(tables.map((table) => [table.id, table]));
	const links: Links = new Map();
	const pointsAtNothing = new Set(byId.keys());

	for (const edge of edges) {
		if (edge.source === edge.target || !byId.has(edge.source) || !byId.has(edge.target)) continue;

		links.set(edge.source, (links.get(edge.source) ?? new Set()).add(edge.target));
		links.set(edge.target, (links.get(edge.target) ?? new Set()).add(edge.source));
		pointsAtNothing.delete(edge.target);
	}

	const left = Math.min(...tables.map((table) => table.position.x));
	const placed = new Map<string, { x: number; y: number }>();
	const grouped = new Set<string>();
	let top = Math.min(...tables.map((table) => table.position.y));
	let right = left + 3 * (TABLE_NODE_WIDTH + ROW_GAP);

	for (const start of tables) {
		if (grouped.has(start.id) || !links.has(start.id)) continue;

		const group = columnsFrom(start, tables, links).flat();
		for (const table of group) grouped.add(table.id);

		const scored = group.map((root) => {
			const columns = columnsFrom(root, group, links);
			const columnOf = new Map(
				columns.flatMap((column, index) => column.map((table) => [table.id, index])),
			);
			const sharing = group.reduce(
				(count, table) =>
					count +
					[...(links.get(table.id) ?? [])].filter(
						(id) => columnOf.get(id) === columnOf.get(table.id),
					).length,
				0,
			);

			return { root, columns, sharing, tall: Math.max(...columns.map(stacked)) };
		});

		const { columns, tall } = scored.reduce((best, each) => {
			if (each.sharing !== best.sharing) return each.sharing < best.sharing ? each : best;
			if (each.tall !== best.tall) return each.tall < best.tall ? each : best;

			// The tables everything leans on read best on the left.
			return pointsAtNothing.has(each.root.id) && !pointsAtNothing.has(best.root.id) ? each : best;
		});

		const middle = new Map<string, number>();
		let x = left;

		for (const column of columns) {
			const near = (table: ErdTableNode) => {
				const joined = [...(links.get(table.id) ?? [])].flatMap((id) => middle.get(id) ?? []);

				return joined.length > 0
					? joined.reduce((sum, value) => sum + value, 0) / joined.length
					: table.position.y;
			};

			column.sort((one, other) => near(one) - near(other) || one.position.y - other.position.y);

			let y = top + (tall - stacked(column)) / 2;

			for (const table of column) {
				placed.set(table.id, { x, y });
				middle.set(table.id, y + height(table) / 2);
				y += height(table) + ROW_GAP;
			}

			x += Math.max(...column.map(width)) + COLUMN_GAP;
		}

		right = Math.max(right, x - COLUMN_GAP);
		top += tall + GROUP_GAP;
	}

	let x = left;
	let rowHeight = 0;

	for (const table of tables) {
		if (grouped.has(table.id)) continue;

		if (x > left && x + width(table) > right) {
			x = left;
			top += rowHeight + ROW_GAP;
			rowHeight = 0;
		}

		placed.set(table.id, { x, y: top });
		x += width(table) + ROW_GAP;
		rowHeight = Math.max(rowHeight, height(table));
	}

	return nodes.map((node) => {
		const position = placed.get(node.id);

		return position ? { ...node, position } : node;
	});
}
