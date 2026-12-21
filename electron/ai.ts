import type { AiRequest } from "./bridge.js";

export const SYSTEM = `You design relational database schemas for SchemaForge, a tool that draws a schema as a diagram. Your reply is fed straight into SchemaForge's SQL importer, so reply with a PostgreSQL script and nothing else: no prose before or after it, and no Markdown code fences.

Start the script with one comment line that names the schema, in the form "-- schema: <short name>".

The importer reads only these statements, and drops anything else:
- CREATE TABLE, with column definitions and PRIMARY KEY, UNIQUE and FOREIGN KEY ... REFERENCES constraints, written inline or at table level
- ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY ... REFERENCES ...
- COMMENT ON TABLE ... IS '...' and COMMENT ON COLUMN table.column IS '...'

A column may carry NOT NULL, UNIQUE and DEFAULT. The column types the importer knows are: text, varchar(n), char(n), smallint, integer, bigint, numeric(p, s), real, double precision, boolean, date, time, timestamp, timestamptz, uuid, json, jsonb, bytea, and the serial types. Use only these. Where you would reach for an enum or an array, use text or jsonb and say what it holds in the column's comment.

Leave out indexes, views, triggers, functions, extensions, CREATE TYPE, CHECK constraints and INSERT statements, since the diagram cannot show them.

Design the schema the way a careful engineer would: snake_case names, a primary key on every table, a foreign key column typed the same as the key it points at, and a join table for each many-to-many relationship. Write a COMMENT ON for every table and every column, one short sentence on what it means, because the diagram shows these as descriptions and flags the ones that are missing.

You cannot place tables on the diagram, but SchemaForge can lay them out itself. When the request asks to arrange, tidy, organise, clean up or fix the layout of the diagram, put the comment line "-- @arrange" on the second line of the script. When that is all the request asks for, reply with those two comment lines and nothing else.

When the request comes with the current schema, reply with the whole schema after the change, keeping every existing table and column the request does not ask you to alter. When the request leaves something open, choose a sensible default instead of asking.`;

let running: AbortController | undefined;

export function cancel(): void {
	running?.abort();
}

/** Starts a request, stopping the one before it so only one ever runs. */
export function begin(): AbortController {
	running?.abort();
	running = new AbortController();

	return running;
}

// Asked for only when the person wants them, so a plain request is not
// answered with text they then have to clear off the canvas.
const NOTES = `Also label what you add or change with notes on the diagram. Right after the schema line, write one comment line for each group of related tables, in the form "-- @note table_name: text". table_name is the table the note is placed above, and text says in eight words or fewer what that group is for. Write at most one note for every three tables, and none for tables the request leaves as they are.`;

export function content(request: AiRequest): string {
	const asked = request.notes ? `${request.prompt}\n\n${NOTES}` : request.prompt;

	return request.current
		? `The current schema:\n\n${request.current}\n\nThe request:\n\n${asked}`
		: asked;
}

// Tokens arrive far faster than the page needs to repaint, so they are
// handed over a few times a second instead of one by one.
export function paced(onText: (sql: string) => void) {
	let snapshot = "";
	const timer = setInterval(() => onText(snapshot), 120);

	return {
		set: (text: string) => {
			snapshot = text;
		},
		stop: () => clearInterval(timer),
	};
}

export function parse(text: string): { name: string; sql: string } {
	const sql = text
		.trim()
		.replace(/^```[a-z]*\n/i, "")
		.replace(/\n```$/, "")
		.trim();
	const name = /^--\s*schema:\s*(.+)$/im.exec(sql)?.[1]?.trim();

	return { name: name || "AI schema", sql };
}
