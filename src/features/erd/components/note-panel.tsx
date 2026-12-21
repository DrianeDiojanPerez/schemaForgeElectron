import { memo } from "react";
import {
	AlignCenterIcon,
	AlignLeftIcon,
	AlignRightIcon,
	ArrowDownIcon,
	ArrowDownToLineIcon,
	ArrowUpIcon,
	ArrowUpToLineIcon,
	CopyIcon,
	Trash2Icon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

import { NOTE_ALIGNS, NOTE_COLORS, NOTE_FONTS, NOTE_SIZES } from "../lib/notes";
import type { Layer } from "../lib/notes";
import type { NoteNodeData } from "../types/erd";

const ALIGN_ICONS: Record<NoteNodeData["align"], LucideIcon> = {
	left: AlignLeftIcon,
	center: AlignCenterIcon,
	right: AlignRightIcon,
};

const LAYERS: { to: Layer; label: string; icon: LucideIcon }[] = [
	{ to: "back", label: "Send to back", icon: ArrowDownToLineIcon },
	{ to: "backward", label: "Send backward", icon: ArrowDownIcon },
	{ to: "forward", label: "Bring forward", icon: ArrowUpIcon },
	{ to: "front", label: "Bring to front", icon: ArrowUpToLineIcon },
];

function Part({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<div className="flex flex-col gap-2">
			<span className="text-xs text-muted-foreground">{title}</span>
			{children}
		</div>
	);
}

export type NotePanelProps = {
	/** How the picked note is written. With several picked, the first of them. */
	note: NoteNodeData;
	onChange: (change: Partial<NoteNodeData>) => void;
	onLayer: (to: Layer) => void;
	onDuplicate: () => void;
	onRemove: () => void;
};

/** How the picked text is written, and what can be done with it. */
export const NotePanel = memo(function NotePanel({
	note,
	onChange,
	onLayer,
	onDuplicate,
	onRemove,
}: NotePanelProps) {
	return (
		<section
			aria-label="Text"
			// A press here would take the focus from text being typed, which
			// ends the typing and throws away a box with nothing in it yet.
			onMouseDown={(event) => event.preventDefault()}
			className="flex w-64 flex-col gap-4 rounded-lg border border-border bg-card p-3 shadow-md"
		>
			<Part title="Colour">
				<div className="flex gap-1.5">
					{NOTE_COLORS.map((color) => (
						<button
							key={color.id}
							type="button"
							aria-label={color.label}
							aria-pressed={note.color === color.id}
							onClick={() => onChange({ color: color.id })}
							className={cn(
								"size-6 rounded-md outline-offset-2 outline-primary aria-pressed:outline-2",
								color.swatch,
							)}
						/>
					))}
				</div>
			</Part>

			<Part title="Font">
				<ToggleGroup
					value={[note.font]}
					onValueChange={([font]) => font && onChange({ font: font as NoteNodeData["font"] })}
				>
					{NOTE_FONTS.map((font) => (
						<ToggleGroupItem key={font.id} value={font.id} size="sm" aria-label={font.label}>
							<span className={font.className}>{font.label}</span>
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</Part>

			<Part title="Size">
				<ToggleGroup
					value={NOTE_SIZES.filter((size) => size.fontSize === note.fontSize).map(
						(size) => size.id,
					)}
					onValueChange={([picked]) => {
						const size = NOTE_SIZES.find((each) => each.id === picked);

						if (size) onChange({ fontSize: size.fontSize });
					}}
				>
					{NOTE_SIZES.map((size) => (
						<ToggleGroupItem key={size.id} value={size.id} size="sm">
							{size.label}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</Part>

			<Part title="Align">
				<ToggleGroup
					value={[note.align]}
					onValueChange={([align]) => align && onChange({ align: align as NoteNodeData["align"] })}
				>
					{NOTE_ALIGNS.map((align) => {
						const Icon = ALIGN_ICONS[align.id];

						return (
							<ToggleGroupItem key={align.id} value={align.id} size="sm" aria-label={align.label}>
								<Icon />
							</ToggleGroupItem>
						);
					})}
				</ToggleGroup>
			</Part>

			<Part title="Opacity">
				<Slider
					aria-label="Opacity"
					min={10}
					max={100}
					step={10}
					value={[note.opacity]}
					onValueChange={(value) => onChange({ opacity: Array.isArray(value) ? value[0] : value })}
				/>
			</Part>

			<Part title="Layers">
				<div className="flex gap-1">
					{LAYERS.map(({ to, label, icon: Icon }) => (
						<Button
							key={to}
							variant="ghost"
							size="icon-sm"
							aria-label={label}
							title={label}
							onClick={() => onLayer(to)}
						>
							<Icon />
						</Button>
					))}
				</div>
			</Part>

			<Part title="Actions">
				<div className="flex gap-1">
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Duplicate"
						title="Duplicate"
						onClick={onDuplicate}
					>
						<CopyIcon />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Delete"
						title="Delete"
						onClick={onRemove}
					>
						<Trash2Icon />
					</Button>
				</div>
			</Part>
		</section>
	);
});
