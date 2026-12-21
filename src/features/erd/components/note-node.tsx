import { memo, useEffect, useRef, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";

import { cn } from "@/lib/utils";

import {
	isFresh,
	NOTE_ALIGNS,
	NOTE_COLORS,
	NOTE_FONTS,
	NOTE_OPACITIES,
	pulled,
	turnedTo,
} from "../lib/notes";
import type { Corner } from "../lib/notes";
import type { ErdNoteNode } from "../types/erd";
import { useGraphActions } from "./graph-actions-context";

const classOf = <T extends string>(choices: { id: T; className: string }[], id: T) =>
	choices.find((choice) => choice.id === id)?.className;

const HANDLE = "nodrag nopan absolute border border-primary bg-background";

const CORNERS: { corner: Corner; className: string }[] = [
	{ corner: "nw", className: "-top-1 -left-1 cursor-nwse-resize" },
	{ corner: "ne", className: "-top-1 -right-1 cursor-nesw-resize" },
	{ corner: "sw", className: "-bottom-1 -left-1 cursor-nesw-resize" },
	{ corner: "se", className: "-right-1 -bottom-1 cursor-nwse-resize" },
];

/** Text written on the canvas. Double-click to change it. */
export const NoteNode = memo(function NoteNode({
	id,
	data,
	selected,
	width = 0,
	height = 0,
	positionAbsoluteX,
	positionAbsoluteY,
}: NodeProps<ErdNoteNode>) {
	const { changeNote, removeNote, readOnly } = useGraphActions();
	const { screenToFlowPosition } = useReactFlow();
	const [editing, setEditing] = useState(() => isFresh(id));
	const field = useRef<HTMLTextAreaElement>(null);

	// React Flow keeps a new node hidden until it has measured it, and a
	// hidden field refuses the focus, so it is asked for until it is given.
	useEffect(() => {
		if (!editing) return;

		let tries = 0;
		let frame = requestAnimationFrame(function focus() {
			const input = field.current;
			if (!input) return;

			input.focus();
			if (document.activeElement === input) {
				input.setSelectionRange(input.value.length, input.value.length);
			} else if (tries++ < 20) {
				frame = requestAnimationFrame(focus);
			}
		});

		return () => cancelAnimationFrame(frame);
	}, [editing]);

	const keep = () => {
		const text = (field.current?.value ?? "").trimEnd();

		setEditing(false);

		if (text === "") removeNote(id);
		else if (text !== data.text) changeNote(id, { text });
	};

	// The box and the text as they were when a handle was taken, which
	// every move is worked out from, so the pull never drifts.
	const held = useRef<{
		box: { x: number; y: number; width: number; height: number };
		fontSize: number;
		angle: number;
	} | null>(null);

	const take = (event: React.PointerEvent<HTMLElement>) => {
		if (event.button !== 0) return;

		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);
		held.current = {
			box: { x: positionAbsoluteX, y: positionAbsoluteY, width, height },
			fontSize: data.fontSize,
			angle: data.angle,
		};
	};
	const letGo = () => {
		held.current = null;
	};
	const pull = (corner: Corner) => (event: React.PointerEvent<HTMLElement>) => {
		if (!held.current) return;

		const pointer = screenToFlowPosition({ x: event.clientX, y: event.clientY });
		const { fontSize, position } = pulled(held.current.box, held.current, corner, pointer);

		changeNote(id, { fontSize }, position);
	};
	const turn = (event: React.PointerEvent<HTMLElement>) => {
		if (!held.current) return;

		const pointer = screenToFlowPosition({ x: event.clientX, y: event.clientY });

		changeNote(id, { angle: turnedTo(held.current.box, pointer, event.shiftKey) });
	};

	const look = cn(
		"sf-note block min-w-4 whitespace-pre",
		classOf(NOTE_COLORS, data.color),
		classOf(NOTE_FONTS, data.font),
		classOf(NOTE_ALIGNS, data.align),
		NOTE_OPACITIES[data.opacity],
	);

	return (
		<div
			className="sf-note-box relative"
			style={
				{
					"--note-size": `${data.fontSize}px`,
					"--note-angle": `${data.angle}deg`,
				} as React.CSSProperties
			}
		>
			{editing ? (
				<textarea
					ref={field}
					aria-label="Text"
					defaultValue={data.text}
					rows={1}
					spellCheck={false}
					onBlur={keep}
					onKeyDown={(event) => {
						if (event.key === "Escape") event.currentTarget.blur();
					}}
					className={cn(
						look,
						"nodrag nopan field-sizing-content resize-none bg-transparent outline-1 outline-primary/60",
					)}
				/>
			) : (
				<div
					onDoubleClick={() => !readOnly && setEditing(true)}
					className={cn(look, "cursor-default", selected && "outline-1 outline-primary")}
				>
					{data.text}
				</div>
			)}

			{selected && !editing && !readOnly && (
				<>
					{CORNERS.map(({ corner, className }) => (
						<span
							key={corner}
							data-corner={corner}
							onPointerDown={take}
							onPointerMove={pull(corner)}
							onPointerUp={letGo}
							onPointerCancel={letGo}
							className={cn(HANDLE, "size-2 rounded-xs", className)}
						/>
					))}
					<span
						data-corner="turn"
						onPointerDown={take}
						onPointerMove={turn}
						onPointerUp={letGo}
						onPointerCancel={letGo}
						className={cn(
							HANDLE,
							"-top-6 left-1/2 size-2.5 -translate-x-1/2 cursor-grab rounded-full",
						)}
					/>
				</>
			)}
		</div>
	);
});
