import { expect, test } from "vitest";

import { addDiagram } from "@/features/erd/lib/add-diagram";
import type { ErdEdge, ErdTableNode, TableColumn } from "@/features/erd/types/erd";

const column = (id: string, name: string): TableColumn => ({
	id,
	name,
	format: "uuid",
	isPrimary: name === "id",
	isNullable: false,
	isUnique: false,
	isIdentity: false,
});

const table = (
	id: string,
	name: string,
	x: number,
	columns: TableColumn[],
	number = 1,
): ErdTableNode => ({
	id,
	type: "table",
	position: { x, y: 50 },
	data: { id: number, schema: "public", name, columns },
});

const edge = (id: string, source: string, from: string, target: string, to: string): ErdEdge => ({
	id,
	source,
	sourceHandle: `${from}-right`,
	target,
	targetHandle: `${to}-left`,
	type: "relationship",
	data: { relationshipType: "one-to-many" },
});

const users = table("old-users", "users", 100, [
	column("old-users-id", "id"),
	column("old-users-nick", "nick"),
]);

const drawn = {
	nodes: [
		table("new-users", "Users", 0, [
			column("new-users-id", "id"),
			column("new-users-plan", "plan"),
		]),
		table("new-orders", "orders", 400, [
			column("new-orders-id", "id"),
			column("new-orders-user", "user_id"),
		]),
	],
	edges: [edge("e1", "new-users", "new-users-id", "new-orders", "new-orders-user")],
};

test("a table already on the canvas keeps its place and columns and gains the new ones", () => {
	const result = addDiagram([users], [], drawn);
	const kept = result.nodes[0] as ErdTableNode;

	expect(kept.id).toBe("old-users");
	expect(kept.position).toEqual(users.position);
	expect(kept.data.columns.map((each) => each.id)).toEqual([
		"old-users-id",
		"old-users-nick",
		"new-users-plan",
	]);
});

test("a new table lands to the right and is joined to the table that was there", () => {
	const result = addDiagram([users], [], drawn);
	const orders = result.nodes[1] as ErdTableNode;

	expect(result.nodes).toHaveLength(2);
	expect(orders.data.id).toBe(2);
	expect(orders.position).toEqual({ x: 100 + 320 + 120, y: 50 });
	expect(result.edges).toEqual([
		expect.objectContaining({
			source: "old-users",
			sourceHandle: "old-users-id-right",
			target: "new-orders",
			targetHandle: "new-orders-user-left",
		}),
	]);
});

test("a table that lands while the AI is still writing gets its notes and later tables after", () => {
	const [first, second] = drawn.nodes;
	const early = addDiagram([users], [], { nodes: [first, second], edges: [] });
	const noted = { ...second, data: { ...second.data, description: "What was bought" } };
	const third = table("new-items", "items", 800, [column("new-items-id", "id")]);
	const late = addDiagram(early.nodes, early.edges, {
		nodes: [first, noted, third],
		edges: drawn.edges,
	});

	expect(late.nodes.map((node) => node.position)).toEqual([
		users.position,
		{ x: 540, y: 50 },
		{ x: 540 + 320 + 120, y: 50 },
	]);
	expect((late.nodes[1] as ErdTableNode).data.description).toBe("What was bought");
	expect(late.edges).toHaveLength(1);
});

test("drawing the same thing twice adds nothing the second time", () => {
	const once = addDiagram([users], [], drawn);
	const twice = addDiagram(once.nodes, once.edges, drawn);

	expect(twice.nodes).toHaveLength(2);
	expect(twice.edges).toHaveLength(1);
});
