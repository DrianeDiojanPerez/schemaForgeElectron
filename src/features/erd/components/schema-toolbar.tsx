import { memo, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
	BracesIcon,
	CodeXmlIcon,
	DownloadIcon,
	FileArchiveIcon,
	FileCodeIcon,
	FilePlusIcon,
	FolderOpenIcon,
	ImageIcon,
	SettingsIcon,
	SparklesIcon,
	TablePropertiesIcon,
	TypeIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ImportFormat } from "@/server/rpc/schema";

import { TOUR } from "../lib/tour";
import { DiagnosticsMenu } from "./diagnostics-menu";
import type { DiagnosticsMenuProps } from "./diagnostics-menu";
import { MigrationDialog } from "./migration-dialog";

export type SchemaToolbarProps = {
	generating: boolean;
	onAddTable: () => void;
	onAddNote: () => void;
	onGenerate: () => void;
	/** Asks for the script ahead of the click, as the pointer arrives. */
	onPrefetchSql: () => void;
	onExportSql: () => void;
	onExportJson: () => void;
	onExportSvg: () => void;
	onExportHtml: () => void;
	onImport: (content: string, format: ImportFormat) => void;
	onNewSchema: () => void;
	/** Only the desktop app has an AI to ask, so a browser leaves this out. */
	onAskAi?: () => void;
	settingsOpen: boolean;
	onSettingsOpenChange: (open: boolean, byKeyboard?: boolean) => void;
	/** Holds the bar up for as long as something is pointing at it. */
	raised?: boolean;
	/** Lets the bar drop out of the way between uses. Off, it stays put. */
	hides?: boolean;
	/** The schema is only to be looked at, so the bar offers nothing that would change it. */
	readOnly?: boolean;
	/** Left out while there is nothing to show. */
	diagnostics?: Pick<DiagnosticsMenuProps, "diagnostics" | "checked" | "shown" | "onShownChange">;
};

/** Astro's HOVER_DELAY, the wait before the bar drops back. */
const LINGER = 2000;

/** Astro's DEVBAR_HITBOX_ABOVE, the strip that catches a pointer on its way. */
const REACH = 42;

// Astro's own shadow, six layers of their near-black. It stays that colour in
// both themes, since a shadow drawn in the foreground glows white on a dark
// canvas instead of sitting the bar down on it.
const SHADOW = "shadow-toolbar";

// 40 tall inside a 1px border, a fill that thins towards the bottom, and the
// ends clipped so the first and last items round with the bar.
const BAR =
	"nodrag nopan pointer-events-auto flex h-10.5 items-stretch overflow-hidden rounded-full border border-border bg-linear-to-b from-card to-card/88";

// Astro's curve, which carries the bar a little past its mark and settles back.
const SLIDE = "transition-transform duration-350 ease-back";

const ITEM = "h-full w-11";

const FILES = [
	{ id: "sql", label: "SQL", extension: ".sql", icon: FileCodeIcon },
	{ id: "svg", label: "Diagram", extension: ".svg", icon: ImageIcon },
	{ id: "html", label: "HTML", extension: ".html", icon: CodeXmlIcon },
	{ id: "json", label: "JSON", extension: ".json", icon: BracesIcon },
] as const;

export const SchemaToolbar = memo(function SchemaToolbar({
	generating,
	onAddTable,
	onAddNote,
	onGenerate,
	onPrefetchSql,
	onExportSql,
	onExportJson,
	onExportSvg,
	onExportHtml,
	onImport,
	onNewSchema,
	onAskAi,
	settingsOpen,
	onSettingsOpenChange,
	raised = false,
	hides = false,
	readOnly = false,
	diagnostics,
}: SchemaToolbarProps) {
	const picker = useRef<HTMLInputElement>(null);

	const pick = (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		// Cleared so choosing the same file again still counts as a change.
		event.target.value = "";
		if (!file) return;

		const format: ImportFormat = file.name.toLowerCase().endsWith(".sql") ? "SQL" : "JSON";

		void file.text().then((content) => onImport(content, format));
	};
	// Up to begin with, so the two things it holds are there to be found. The
	// first time the pointer comes and goes is what hands it the run of itself.
	const [wanted, setWanted] = useState(true);
	const [exporting, setExporting] = useState(false);
	const [migrating, setMigrating] = useState(false);
	const [checking, setChecking] = useState(false);
	// The bug keeps the colour of the other icons until it has slid in, so an
	// answer that was already back still shows as a change.
	const [entered, setEntered] = useState(false);
	if (!diagnostics && entered) setEntered(false);
	const dropping = useRef<number | undefined>(undefined);
	const settling = useRef(false);
	const typed = useRef(false);

	const show = () => {
		window.clearTimeout(dropping.current);
		setWanted(true);
	};

	// Leaving does not drop the bar at once, so a pointer that slips off an edge
	// on its way to the next button keeps what it was aiming at.
	const hide = () => {
		window.clearTimeout(dropping.current);
		dropping.current = window.setTimeout(() => setWanted(false), LINGER);
	};

	useEffect(() => {
		const dismiss = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;

			window.clearTimeout(dropping.current);
			setWanted(false);
		};

		document.addEventListener("keyup", dismiss);

		return () => {
			document.removeEventListener("keyup", dismiss);
			window.clearTimeout(dropping.current);
		};
	}, []);

	const opened = exporting || migrating || checking || settingsOpen;

	// The menu and the dialog stand away from the bar, so the pointer is off it
	// the whole time they are open and it would drop out from under them.
	const up = !hides || wanted || opened || raised;

	// What one of them hands back on the way out is let past. Focus returns to
	// the button that opened it, which is the menu tidying up rather than the
	// reader asking for the bar again. The settings dialog opened with the
	// keyboard is the one that means it, so that focus keeps the bar up.
	useEffect(() => {
		if (opened) {
			settling.current = !(settingsOpen && typed.current);
			return;
		}

		if (!settling.current) return;

		const done = window.setTimeout(() => (settling.current = false), 350);

		return () => window.clearTimeout(done);
	}, [opened, settingsOpen]);

	return (
		<div
			className={cn(
				"pointer-events-none flex flex-col items-center",
				SLIDE,
				!up && "translate-y-10",
			)}
			onMouseEnter={show}
			onMouseLeave={hide}
			// Focus holds the bar up for someone working the keyboard, who has
			// nothing else to hold it with.
			onFocus={() => !settling.current && show()}
			onBlur={hide}
		>
			{/* Room above the bar to aim at while it is down, since the sliver left
          showing is a thin thing to hit. It is given back once the bar is up. */}
			<div className="pointer-events-auto w-full" style={{ height: up ? 0 : REACH }} />

			<div id={TOUR.toolbar} className={cn(BAR, SHADOW)}>
				<TooltipProvider delay={200}>
					{!readOnly && (
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										variant="bar"
										size="icon"
										aria-label="New table"
										onClick={onAddTable}
										className={cn(ITEM, "w-10.5", !up && "opacity-20")}
									/>
								}
							>
								<TablePropertiesIcon className="ml-1 size-5" />
							</TooltipTrigger>
							<TooltipContent>New table</TooltipContent>
						</Tooltip>
					)}

					{!readOnly && (
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										variant="bar"
										size="icon"
										aria-label="New text"
										onClick={onAddNote}
										className={cn(ITEM, !up && "opacity-20")}
									/>
								}
							>
								<TypeIcon className="size-5" />
							</TooltipTrigger>
							<TooltipContent>New text</TooltipContent>
						</Tooltip>
					)}

					{onAskAi && (
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										variant="bar"
										size="icon"
										aria-label="Ask AI"
										onClick={onAskAi}
										className={cn(ITEM, !up && "opacity-20")}
									/>
								}
							>
								<SparklesIcon className="size-5" />
							</TooltipTrigger>
							<TooltipContent>Ask AI</TooltipContent>
						</Tooltip>
					)}

					<Tooltip>
						<TooltipTrigger
							render={
								<Button
									variant="bar"
									size="icon"
									aria-label="Generate SQL"
									disabled={generating}
									onPointerEnter={onPrefetchSql}
									onFocus={onPrefetchSql}
									onClick={onGenerate}
									className={cn(ITEM, readOnly && "w-10.5", !up && "opacity-20")}
								/>
							}
						>
							<FileCodeIcon className="size-5" />
						</TooltipTrigger>
						<TooltipContent>Generate SQL</TooltipContent>
					</Tooltip>

					<DropdownMenu open={exporting} onOpenChange={setExporting}>
						<Tooltip>
							<TooltipTrigger
								render={
									<DropdownMenuTrigger
										render={
											<Button
												variant="bar"
												size="icon"
												aria-label="Export"
												className={cn(ITEM, !up && "opacity-20")}
											/>
										}
									/>
								}
							>
								<DownloadIcon className="size-5" />
							</TooltipTrigger>
							<TooltipContent>Export</TooltipContent>
						</Tooltip>

						{/* Wider than the button it hangs off, which the default width
                would otherwise pin it to. */}
						<DropdownMenuContent side="top" align="end" sideOffset={10} className="w-44">
							<DropdownMenuGroup>
								<DropdownMenuLabel>Export as</DropdownMenuLabel>
								{FILES.map((file) => (
									<DropdownMenuItem
										key={file.id}
										onPointerEnter={file.id === "sql" ? onPrefetchSql : undefined}
										onClick={() => {
											if (file.id === "sql") onExportSql();
											else if (file.id === "json") onExportJson();
											else if (file.id === "svg") onExportSvg();
											else onExportHtml();
										}}
									>
										<file.icon />
										{file.label}
										<DropdownMenuShortcut>{file.extension}</DropdownMenuShortcut>
									</DropdownMenuItem>
								))}
							</DropdownMenuGroup>

							<DropdownMenuSeparator />

							<DropdownMenuItem onClick={() => setMigrating(true)}>
								<FileArchiveIcon />
								Migration
								<DropdownMenuShortcut>.zip</DropdownMenuShortcut>
							</DropdownMenuItem>

							<DropdownMenuSeparator />

							<DropdownMenuItem onClick={() => picker.current?.click()}>
								<FolderOpenIcon />
								Import
								<DropdownMenuShortcut>.json .sql</DropdownMenuShortcut>
							</DropdownMenuItem>

							<DropdownMenuItem onClick={onNewSchema}>
								<FilePlusIcon />
								New schema
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>

					<input
						ref={picker}
						type="file"
						accept=".json,.sql,application/json,application/sql"
						className="hidden"
						onChange={pick}
					/>

					{/* Opens up a slot of its own, so the bar widens around it rather
              than jumping to the new size. */}
					<AnimatePresence>
						{diagnostics && (
							<motion.div
								key="diagnostics"
								initial={{ width: 0, opacity: 0 }}
								animate={{ width: 44, opacity: 1 }}
								exit={{ width: 0, opacity: 0 }}
								transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
								onAnimationComplete={() => setEntered(true)}
								className="flex h-full overflow-hidden"
							>
								<DiagnosticsMenu
									{...diagnostics}
									checked={diagnostics.checked && entered}
									open={checking}
									onOpenChange={setChecking}
									className={cn(ITEM, "shrink-0", !up && "opacity-20")}
								/>
							</motion.div>
						)}
					</AnimatePresence>

					<Separator orientation="vertical" />

					<Tooltip>
						<TooltipTrigger
							render={
								<Button
									variant="bar"
									size="icon"
									aria-label="Canvas settings"
									// A click carries the number of clicks behind it, so a zero
									// is a button pressed with the keyboard rather than aimed at.
									onClick={(event) => {
										typed.current = event.detail === 0;
										onSettingsOpenChange(true, typed.current);
									}}
									className={cn(ITEM, "w-10.5", !up && "opacity-20")}
								/>
							}
						>
							<SettingsIcon className="mr-1 size-5" />
						</TooltipTrigger>
						<TooltipContent>Settings</TooltipContent>
					</Tooltip>
				</TooltipProvider>
			</div>

			{/* The same strip below, so the bar is still reachable from the very
          bottom edge of the window. */}
			<div className="pointer-events-auto h-4 w-full" />

			<MigrationDialog open={migrating} onOpenChange={setMigrating} />
		</div>
	);
});
