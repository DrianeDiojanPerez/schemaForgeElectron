import { expect, test } from "vitest";

import { outline } from "@/features/erd/lib/schema-outline";
import type { ErdEdge, ErdTableNode } from "@/features/erd/types/erd";

const flags = { isPrimary: false, isNullable: true, isUnique: false, isIdentity: false };

const users: ErdTableNode = {
	id: "users",
	type: "table",
	position: { x: 0, y: 0 },
	data: {
		id: 1,
		schema: "public",
		name: "users",
		columns: [
			{ ...flags, id: "users-id", name: "id", format: "uuid", isPrimary: true, isNullable: false },
			{ ...flags, id: "users-shape", name: "shape", format: "not_a_known_type" },
		],
	},
};

const posts: ErdTableNode = {
	id: "posts",
	type: "table",
	position: { x: 400, y: 0 },
	data: {
		id: 2,
		schema: "public",
		name: "posts",
		columns: [{ ...flags, id: "posts-user", name: "user_id", format: "uuid", isNullable: false }],
	},
};

const edge: ErdEdge = {
	id: "e1",
	source: "users",
	sourceHandle: "users-id-right",
	target: "posts",
	targetHandle: "posts-user-left",
	type: "relationship",
};

test("an empty canvas has nothing to tell the AI", () => {
	expect(outline([], [])).toBeUndefined();
});

test("the tables are still listed when a column has a type the backend does not know", () => {
	expect(outline([users, posts], [edge])).toBe(
		[
			"table users",
			"  id uuid primary key not null",
			"  shape not_a_known_type",
			"",
			"table posts",
			"  user_id uuid not null references users(id)",
		].join("\n"),
	);
});
