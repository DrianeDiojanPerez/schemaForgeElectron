import { expect, test } from "vitest";

import { finished } from "@/features/erd/lib/sql-statements";

test("a table still being written is left out", () => {
	const sql = "CREATE TABLE a (id uuid);\nCREATE TABLE b (id uu";

	expect(finished(sql)).toEqual({ sql: "CREATE TABLE a (id uuid);", tables: 1 });
});

test("a semicolon in a quote or a comment does not end the statement", () => {
	const sql = "-- one; two\nCREATE TABLE a (note text DEFAULT 'x;y'); CREATE TABLE b (";

	expect(finished(sql)).toEqual({
		sql: "-- one; two\nCREATE TABLE a (note text DEFAULT 'x;y');",
		tables: 1,
	});
});

test("nothing is whole before the first semicolon", () => {
	expect(finished("CREATE TABLE a (id")).toEqual({ sql: "", tables: 0 });
});
