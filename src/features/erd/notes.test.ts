import { beforeEach, describe, expect, it, vi } from "vitest";

import { arrange } from "./lib/arrange";
import { isTableNode } from "./lib/node-guards";
import { EMPTY_SCHEMA } from "@/features/schema/types/schema";

import {
	carryNotes,
	forgetBrowserNotes,
	keptNotes,
	newNote,
	noteFrom,
	notesIn,
	pulled,
	relayer,
	turnedTo,
	withBrowserNotes,
} from "./lib/notes";
import { toDiagram, toDraft } from "./lib/schema-adapter";
import type { ErdNode, ErdNoteNode } from "./types/erd";

const note = (id: string, text: string, zIndex?: number): ErdNoteNode => ({
	...newNote({ x: 10, y: 20 }),
	id,
	zIndex,
	data: { ...newNote({ x: 0, y: 0 }).data, text },
});

beforeEach(() => {
	const kept = new Map<string, string>();

	vi.stubGlobal("localStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
	});
});

describe("text on the canvas", () => {
	it("is not taken for a table", () => {
		expect(isTableNode(note("a", "hello"))).toBe(false);
	});

	it("stays where it is when the tables are arranged", () => {
		const [kept] = arrange([note("a", "hello")], []);

		expect(kept.position).toEqual({ x: 10, y: 20 });
	});

	it("goes to the backend with the schema and comes back as it was written", () => {
		const written = {
			...note("a", "hello", 2),
			data: { ...note("a", "hello").data, color: "red" as const, fontSize: 33.5, angle: 45 },
		};
		const sent = toDraft("shop", "", [written, note("b", "")], []);

		if (!sent.ok) throw new Error("the draft was refused");

		expect(sent.draft.notes).toEqual([
			{ ...written.data, id: "a", position: { x: 10, y: 20 }, level: 2 },
		]);
		expect(toDiagram({ ...EMPTY_SCHEMA, ...sent.draft }).nodes).toEqual([
			{ id: "a", type: "note", position: { x: 10, y: 20 }, zIndex: 2, data: written.data },
		]);
	});

	it("falls back to the plain look when what was kept is not a choice any more", () => {
		const drawn = noteFrom({
			...keptNotes([note("a", "hi")])[0],
			color: "pink" as never,
			opacity: 55,
			fontSize: 9000,
		});

		expect(drawn.data).toMatchObject({ color: "plain", opacity: 100, fontSize: 20 });
	});

	it("is carried over from the browser once, and forgotten there when the schema is saved", () => {
		localStorage.setItem(
			"erd-notes",
			JSON.stringify({ s: [keptNotes([note("a", "old")])[0], { id: 3 }] }),
		);

		const carried = withBrowserNotes([], "s");

		expect(carried.map((node) => node.id)).toEqual(["a"]);
		expect(withBrowserNotes(carried, "s")).toBe(carried);
		expect(withBrowserNotes([], "other")).toEqual([]);

		forgetBrowserNotes("s");

		expect(withBrowserNotes([], "s")).toEqual([]);
	});

	it("moves up and down the pile and never below the tables", () => {
		const pile = [note("a", "one", 0), note("b", "two", 3)];
		const level = (nodes: ReturnType<typeof relayer>, id: string) =>
			nodes.find((node) => node.id === id)?.zIndex;

		expect(level(relayer(pile, new Set(["a"]), "front"), "a")).toBe(4);
		expect(level(relayer(pile, new Set(["b"]), "back"), "b")).toBe(0);
		expect(level(relayer(pile, new Set(["a"]), "backward"), "a")).toBe(0);
		expect(level(relayer(pile, new Set(["a"]), "forward"), "b")).toBe(3);
	});

	const box = { x: 100, y: 100, width: 200, height: 50 };

	it("grows from the corner across when a corner is pulled out", () => {
		const grown = pulled(box, { fontSize: 20, angle: 0 }, "se", { x: 500, y: 200 });

		expect(grown).toEqual({ fontSize: 40, position: { x: 100, y: 100 } });

		const fromTopLeft = pulled(box, { fontSize: 20, angle: 0 }, "nw", { x: -100, y: 50 });

		expect(fromTopLeft).toEqual({ fontSize: 40, position: { x: -100, y: 50 } });
	});

	it("keeps the far corner still when the box is turned", () => {
		const { fontSize, position } = pulled(box, { fontSize: 20, angle: 90 }, "se", {
			x: 125,
			y: 425,
		});
		const farCorner = { x: position.x + 250, y: position.y - 150 };

		expect(fontSize).toBe(40);
		expect(farCorner.x).toBeCloseTo(225);
		expect(farCorner.y).toBeCloseTo(25);
	});

	it("stops at the smallest and the largest text", () => {
		expect(pulled(box, { fontSize: 20, angle: 0 }, "se", { x: 101, y: 100 }).fontSize).toBe(8);
		expect(pulled(box, { fontSize: 20, angle: 0 }, "se", { x: 9000, y: 100 }).fontSize).toBe(240);
	});

	it("turns to where its handle is taken, in steps with the key held", () => {
		expect(turnedTo(box, { x: 200, y: 0 }, false)).toBe(0);
		expect(turnedTo(box, { x: 400, y: 125 }, false)).toBe(90);
		expect(turnedTo(box, { x: 200, y: 400 }, false)).toBe(-180);
		expect(turnedTo(box, { x: 310, y: 20 }, true)).toBe(45);
	});

	const users: ErdNode[] = [
		{
			id: "users",
			type: "table",
			position: { x: 300, y: 200 },
			data: { id: 1, schema: "public", name: "users", columns: [] },
		},
	];

	it("writes the notes a script asks for above the tables they name", () => {
		const sql = "-- schema: shop\n-- @note public.Users: who can sign in\n-- @note gone: nothing\n";
		const made = notesIn(sql, users);

		expect(made.map((each) => each.data.text)).toEqual(["who can sign in"]);
		expect(made[0].position).toEqual({ x: 300, y: 156 });
		expect(notesIn(sql, [...users, ...made])).toEqual([]);
		expect(notesIn("-- @note users: sign-in and profiles", [...users, ...made])).toEqual([]);
	});

	it("moves a note with the table under it", () => {
		const label = { ...note("a", "who can sign in"), position: { x: 300, y: 156 } };
		const far = { ...note("b", "todo"), position: { x: 900, y: 900 } };
		const moved = users.map((node) => ({ ...node, position: { x: 50, y: 500 } }));
		const after = carryNotes([...users, label, far], [...moved, label, far]);

		expect(after.find((node) => node.id === "a")?.position).toEqual({ x: 50, y: 456 });
		expect(after.find((node) => node.id === "b")?.position).toEqual({ x: 900, y: 900 });
	});
});
