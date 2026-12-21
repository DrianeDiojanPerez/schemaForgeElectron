import { expect, test } from "vitest";

import { arrange } from "@/features/erd/lib/arrange";
import type { ErdEdge, ErdTableNode } from "@/features/erd/types/erd";

const table = (id: string, x: number, y: number, columns = 2): ErdTableNode => ({
	id,
	type: "table",
	position: { x, y },
	data: {
		id: 1,
		schema: "public",
		name: id,
		columns: Array.from({ length: columns }, (_, index) => ({
			id: `${id}-${index}`,
			name: `c${index}`,
			format: "uuid",
			isPrimary: index === 0,
			isNullable: false,
			isUnique: false,
			isIdentity: false,
		})),
	},
});

// The table that holds the foreign key is the edge's target.
const edge = (referenced: string, referencing: string): ErdEdge => ({
	id: `${referenced}>${referencing}`,
	source: referenced,
	sourceHandle: `${referenced}-0-right`,
	target: referencing,
	targetHandle: `${referencing}-1-left`,
	type: "relationship",
});

const at = (nodes: ReturnType<typeof arrange>, id: string) =>
	nodes.find((node) => node.id === id)!.position;

test("a chain reads left to right from the table the rest lean on", () => {
	const nodes = [table("items", 0, 0), table("orders", 900, 500), table("users", 40, 900)];
	const result = arrange(nodes, [edge("users", "orders"), edge("orders", "items")]);

	expect(at(result, "users").x).toBeLessThan(at(result, "orders").x);
	expect(at(result, "orders").x).toBeLessThan(at(result, "items").x);
});

// A line only knows the two tables it joins. It runs in the gap between
// columns, so it can only be hidden when it has to cross a whole column.
test("joined tables are never more than one column apart", () => {
	const names = ["users", "posts", "comments", "likes", "categories", "tags", "post_tags", "files"];
	const edges = [
		edge("users", "posts"),
		edge("users", "comments"),
		edge("users", "likes"),
		edge("users", "files"),
		edge("posts", "comments"),
		edge("posts", "likes"),
		edge("posts", "files"),
		edge("posts", "post_tags"),
		edge("categories", "posts"),
		edge("tags", "post_tags"),
	];
	const result = arrange(
		names.map((name, index) => table(name, index * 30, index * 30)),
		edges,
	);
	const column = (id: string) => Math.round((at(result, id).x - 0) / (320 + 220));

	for (const each of edges) {
		expect(Math.abs(column(each.source) - column(each.target))).toBeLessThanOrEqual(1);
	}

	const sharing = edges.filter((each) => column(each.source) === column(each.target));

	expect(sharing).toHaveLength(1);
});

test("the block keeps its top left corner and no two tables overlap", () => {
	const nodes = [
		table("users", 200, 300),
		table("posts", 210, 310, 6),
		table("likes", 220, 320),
		table("comments", 230, 330),
		table("notes", 240, 340),
	];
	const result = arrange(nodes, [
		edge("users", "posts"),
		edge("users", "likes"),
		edge("posts", "likes"),
		edge("posts", "comments"),
	]);

	expect(Math.min(...result.map((node) => node.position.x))).toBe(200);
	expect(Math.min(...result.map((node) => node.position.y))).toBe(300);

	const boxes = result.map((node) => ({
		...node.position,
		right: node.position.x + 320,
		bottom: node.position.y + ((node as ErdTableNode).data.columns.length + 2) * 40,
	}));

	for (const [index, one] of boxes.entries()) {
		for (const other of boxes.slice(index + 1)) {
			const apart =
				one.right <= other.x ||
				other.right <= one.x ||
				one.bottom <= other.y ||
				other.bottom <= one.y;

			expect(apart).toBe(true);
		}
	}
});

test("a table with no relationship goes underneath the rest", () => {
	const nodes = [table("users", 0, 0), table("orders", 0, 0), table("notes", 0, 0)];
	const result = arrange(nodes, [edge("users", "orders")]);

	expect(at(result, "notes").y).toBeGreaterThan(at(result, "users").y + 160);
});

test("two tables that point at each other still get placed", () => {
	const nodes = [table("a", 0, 0), table("b", 0, 0)];
	const result = arrange(nodes, [edge("a", "b"), edge("b", "a")]);

	expect(at(result, "a")).not.toEqual(at(result, "b"));
});
