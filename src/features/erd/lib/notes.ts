import type { XYPosition } from "@xyflow/react";

import type { ErdNode, ErdNoteNode, NoteNodeData } from "../types/erd";
import { isNoteNode } from "./node-guards";

type Choice<T extends string> = { id: T; label: string; className: string };

export const NOTE_COLORS: (Choice<NoteNodeData["color"]> & { swatch: string })[] = [
	{ id: "plain", label: "Default", className: "text-foreground", swatch: "bg-foreground" },
	{ id: "red", label: "Red", className: "text-red-500", swatch: "bg-red-500" },
	{ id: "green", label: "Green", className: "text-emerald-500", swatch: "bg-emerald-500" },
	{ id: "blue", label: "Blue", className: "text-blue-500", swatch: "bg-blue-500" },
	{ id: "amber", label: "Amber", className: "text-amber-500", swatch: "bg-amber-500" },
	{
		id: "muted",
		label: "Grey",
		className: "text-muted-foreground",
		swatch: "bg-muted-foreground",
	},
];

export const NOTE_FONTS: Choice<NoteNodeData["font"]>[] = [
	{ id: "hand", label: "Hand", className: "font-hand" },
	{ id: "sans", label: "Normal", className: "font-sans" },
	{ id: "serif", label: "Serif", className: "font-serif" },
	{ id: "mono", label: "Code", className: "font-mono" },
];

export const NOTE_SIZES = [
	{ id: "s", label: "S", fontSize: 16 },
	{ id: "m", label: "M", fontSize: 20 },
	{ id: "l", label: "L", fontSize: 28 },
	{ id: "xl", label: "XL", fontSize: 36 },
] as const;

export const SMALLEST = 8;
export const LARGEST = 240;

export const NOTE_ALIGNS: Choice<NoteNodeData["align"]>[] = [
	{ id: "left", label: "Left", className: "text-left" },
	{ id: "center", label: "Centre", className: "text-center" },
	{ id: "right", label: "Right", className: "text-right" },
];

export const NOTE_OPACITIES: Record<number, string> = {
	10: "opacity-10",
	20: "opacity-20",
	30: "opacity-30",
	40: "opacity-40",
	50: "opacity-50",
	60: "opacity-60",
	70: "opacity-70",
	80: "opacity-80",
	90: "opacity-90",
	100: "opacity-100",
};

const PLAIN: NoteNodeData = {
	text: "",
	color: "plain",
	font: "hand",
	fontSize: 20,
	align: "left",
	opacity: 100,
	angle: 0,
};

const uid = () => crypto.randomUUID().slice(0, 8);

// The notes just made, which open ready to type in. A note read back from
// storage or put back by an undo is not one of them.
const fresh = new Set<string>();

/** Whether the note was made a moment ago and has not been typed in yet. Asking uses it up. */
export function isFresh(id: string): boolean {
	return fresh.delete(id);
}

/** An empty note at `position`, written the way `like` is when there is one. */
export function newNote(position: XYPosition, like?: NoteNodeData): ErdNoteNode {
	const id = `note-${uid()}`;

	fresh.add(id);

	return { id, type: "note", position, selected: true, data: { ...PLAIN, ...like, text: "" } };
}

export function copyOfNote(note: ErdNoteNode): ErdNoteNode {
	return {
		...note,
		id: `note-${uid()}`,
		selected: true,
		dragging: false,
		position: { x: note.position.x + 24, y: note.position.y + 24 },
	};
}

export type Corner = "nw" | "ne" | "sw" | "se";

type Box = { x: number; y: number; width: number; height: number };

const turn = (x: number, y: number, degrees: number) => {
	const angle = (degrees * Math.PI) / 180;

	return {
		x: x * Math.cos(angle) - y * Math.sin(angle),
		y: x * Math.sin(angle) + y * Math.cos(angle),
	};
};

/**
 * The size of the text and the place of its box once `corner` has been
 * pulled to `pointer`. The opposite corner stays where it is, turned or not,
 * and the box keeps its shape, since it is the text that grows.
 */
export function pulled(
	box: Box,
	note: Pick<NoteNodeData, "fontSize" | "angle">,
	corner: Corner,
	pointer: XYPosition,
): { fontSize: number; position: XYPosition } {
	const across = corner.endsWith("e") ? 1 : -1;
	const down = corner.startsWith("s") ? 1 : -1;
	const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const toAnchor = turn((-across * box.width) / 2, (-down * box.height) / 2, note.angle);
	const anchor = { x: centre.x + toAnchor.x, y: centre.y + toAnchor.y };

	const reach = Math.hypot(pointer.x - anchor.x, pointer.y - anchor.y);
	const wanted = (note.fontSize * reach) / Math.hypot(box.width, box.height);
	const fontSize = Math.round(Math.min(LARGEST, Math.max(SMALLEST, wanted)) * 10) / 10;
	const ratio = fontSize / note.fontSize;
	const width = box.width * ratio;
	const height = box.height * ratio;
	const toCentre = turn((across * width) / 2, (down * height) / 2, note.angle);

	return {
		fontSize,
		position: {
			x: anchor.x + toCentre.x - width / 2,
			y: anchor.y + toCentre.y - height / 2,
		},
	};
}

// With the key held the box turns a step at a time, which is how it is
// set level again.
const STEP = 15;

/** How far round the box is turned when its handle, which starts above it, is at `pointer`. */
export function turnedTo(box: Box, pointer: XYPosition, stepped: boolean): number {
	const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const degrees = (Math.atan2(pointer.y - centre.y, pointer.x - centre.x) * 180) / Math.PI + 90;
	const angle = stepped ? Math.round(degrees / STEP) * STEP : Math.round(degrees);

	return ((((angle + 180) % 360) + 360) % 360) - 180;
}

export type Layer = "back" | "backward" | "forward" | "front";

/**
 * The notes with the picked ones moved up or down the pile. A note never
 * goes under a table, so the back of the pile is still in front of those.
 */
export function relayer(nodes: ErdNode[], picked: Set<string>, to: Layer): ErdNode[] {
	const levels = nodes.filter(isNoteNode).map((note) => note.zIndex ?? 0);
	const top = Math.max(0, ...levels);

	return nodes.map((node) => {
		if (!isNoteNode(node) || !picked.has(node.id)) return node;

		const level = node.zIndex ?? 0;
		const next = { back: 0, backward: level - 1, forward: level + 1, front: top + 1 }[to];

		return { ...node, zIndex: Math.max(0, next) };
	});
}

const NOTE_LINE = /^\s*--\s*@note\s+"?([\w.]+)"?\s*:\s*(.+?)\s*$/gim;

// A line of text at the size a note starts at, and the gap left under it.
const ABOVE = 44;

// How far above a table a note can sit and still be read as that table's.
const NEAR = 120;

function labels(at: XYPosition, table: ErdNode): boolean {
	return (
		table.position.y > at.y &&
		table.position.y - at.y <= NEAR &&
		at.x >= table.position.x - NEAR &&
		at.x <= table.position.x + (table.measured?.width ?? NEAR * 2)
	);
}

/**
 * The notes a script asks for, each set just above the table it names.
 * A table that already has text above it gets none, so asking twice
 * about the same tables does not pile one note on another.
 */
export function notesIn(sql: string, nodes: ErdNode[]): ErdNoteNode[] {
	const made: ErdNoteNode[] = [];

	for (const [, name, text] of sql.matchAll(NOTE_LINE)) {
		const plain = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
		const table = nodes.find(
			(node) => node.type === "table" && node.data.name.toLowerCase() === plain,
		);

		if (!table) continue;

		const taken = [...nodes.filter(isNoteNode), ...made].some((note) =>
			labels(note.position, table),
		);

		if (taken) continue;

		made.push({
			id: `note-${uid()}`,
			type: "note",
			position: { x: table.position.x, y: table.position.y - ABOVE },
			data: { ...PLAIN, text },
		});
	}

	return made;
}

/**
 * The nodes after the tables were moved, with each note that sat just above
 * a table moved the same way, so it still labels the table it did.
 */
export function carryNotes(before: ErdNode[], after: ErdNode[]): ErdNode[] {
	const was = new Map(before.map((node) => [node.id, node.position]));
	const tables = before.filter((node) => node.type === "table");

	return after.map((node) => {
		if (!isNoteNode(node)) return node;

		const under = tables
			.filter((table) => labels(node.position, table))
			.reduce<ErdNode | undefined>(
				(nearest, table) => (!nearest || table.position.y < nearest.position.y ? table : nearest),
				undefined,
			);
		const now = under && after.find((each) => each.id === under.id)?.position;
		const then = under && was.get(under.id);

		if (!now || !then) return node;

		return {
			...node,
			position: {
				x: node.position.x + now.x - then.x,
				y: node.position.y + now.y - then.y,
			},
		};
	});
}

/** A note as it is kept, flat, by the backend or by this browser. */
export type KeptNote = NoteNodeData & { id: string; x: number; y: number; level: number };

const known = <T extends string>(choices: Choice<T>[], id: unknown, otherwise: T): T =>
	choices.some((choice) => choice.id === id) ? (id as T) : otherwise;

/** The note to draw for one that was kept, with any choice no longer offered put back to plain. */
export function noteFrom(kept: KeptNote): ErdNoteNode {
	return {
		id: kept.id,
		type: "note",
		position: { x: kept.x, y: kept.y },
		zIndex: Number.isFinite(kept.level) ? Math.max(0, kept.level) : 0,
		data: {
			text: kept.text,
			color: known(NOTE_COLORS, kept.color, PLAIN.color),
			font: known(NOTE_FONTS, kept.font, PLAIN.font),
			fontSize:
				Number.isFinite(kept.fontSize) && kept.fontSize >= SMALLEST && kept.fontSize <= LARGEST
					? kept.fontSize
					: PLAIN.fontSize,
			align: known(NOTE_ALIGNS, kept.align, PLAIN.align),
			opacity: kept.opacity in NOTE_OPACITIES ? kept.opacity : PLAIN.opacity,
			angle: Number.isFinite(kept.angle) ? kept.angle : PLAIN.angle,
		},
	};
}

/** What is kept of the notes drawn. One with nothing written in it yet is not kept. */
export function keptNotes(nodes: ErdNode[]): KeptNote[] {
	return nodes
		.filter(isNoteNode)
		.filter((note) => note.data.text !== "")
		.map((note) => ({
			...note.data,
			id: note.id,
			x: note.position.x,
			y: note.position.y,
			level: note.zIndex ?? 0,
		}));
}

// Notes were kept in the browser before the backend had a place for them.
// What is still there is carried over the next time its schema is saved.
const STORAGE_KEY = "erd-notes";

function read(): Partial<Record<string, KeptNote[]>> {
	try {
		const stored = localStorage.getItem(STORAGE_KEY);
		return stored ? (JSON.parse(stored) as Partial<Record<string, KeptNote[]>>) : {};
	} catch {
		return {};
	}
}

/** The nodes of a schema with the notes this browser still holds for it added, once each. */
export function withBrowserNotes(nodes: ErdNode[], schemaId: string): ErdNode[] {
	const stored = schemaId ? read()[schemaId] : undefined;

	if (!Array.isArray(stored)) return nodes;

	const drawn = new Set(nodes.map((node) => node.id));
	const left = stored
		.filter(
			(note) =>
				typeof note?.id === "string" &&
				typeof note.text === "string" &&
				Number.isFinite(note.x) &&
				Number.isFinite(note.y) &&
				!drawn.has(note.id),
		)
		.map(noteFrom);

	return left.length > 0 ? [...nodes, ...left] : nodes;
}

/** Called once a schema is saved, which is when its notes are safe with the backend. */
export function forgetBrowserNotes(schemaId: string) {
	try {
		const all = read();

		if (!(schemaId in all)) return;

		delete all[schemaId];
		localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
	} catch {
		// Nothing was kept here that the backend does not have now.
	}
}
