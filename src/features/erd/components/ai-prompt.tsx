import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUpIcon, Settings2Icon, SquareIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AiStatus, DesktopBridge } from "@/lib/desktop";
import { notify } from "@/lib/toast";

import { setCanvasPreference, useCanvasPreferences } from "../lib/canvas-preferences";
import { finished } from "../lib/sql-statements";

export type AiPromptProps = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	desktop: DesktopBridge;
	/** The tables on the canvas as text, or nothing when it is empty. */
	current: () => string | undefined;
	/**
	 * Called with the tables written so far each time one more is whole, and
	 * once more with the finished script, marked done. A run's calls share
	 * its number.
	 */
	onDrawn: (sql: string, run: number, done: boolean) => void;
};

const IDEAS = [
	{
		label: "Online store",
		prompt: "An online store with customers, products, orders and payments",
	},
	{ label: "Clinic bookings", prompt: "A clinic with patients, doctors and appointments" },
	{ label: "School", prompt: "A school with students, teachers, courses and enrolments" },
	{ label: "Blog", prompt: "A blog with authors, posts, tags and comments" },
];

const EASE = [0.16, 1, 0.3, 1] as const;
const RISE = { duration: 0.28, ease: EASE } as const;

// Opens as a dot around its orb and stretches out from there. It stops
// short so it covers little of the canvas, and only takes its full length
// once there is something in it to read.
const DOT = "3.125rem";
const SMALL = "20rem";
const STRETCH = { duration: 0.7, ease: [0.3, 0, 0.1, 1] } as const;

// Floats over the canvas, just above the bar, and leaves the canvas usable
// behind it. A dialog would cover the very thing being asked about.
export function AiPrompt({ open, ...panel }: AiPromptProps) {
	return (
		<AnimatePresence>
			{open && (
				<motion.div
					initial={{ opacity: 0, y: 16 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0, y: 12, scale: 0.98 }}
					transition={RISE}
					className="pointer-events-none absolute inset-x-0 bottom-16 z-20 flex justify-center px-4"
				>
					<div className="flex w-full max-w-xl justify-center">
						<AiPanel {...panel} />
					</div>
				</motion.div>
			)}
		</AnimatePresence>
	);
}

function AiPanel({ onOpenChange, desktop, current, onDrawn }: Omit<AiPromptProps, "open">) {
	const [status, setStatus] = useState<AiStatus>();
	const [prompt, setPrompt] = useState("");
	const [existing] = useState(current);
	const [running, setRunning] = useState(false);
	const run = useRef(0);
	const tables = useRef(0);

	useEffect(() => {
		void desktop.ai.status().then(setStatus);

		return () => desktop.ai.cancel();
	}, [desktop]);

	const write = (text: string) => {
		const whole = finished(text.replace(/^\s*```\w*\n/, ""));

		if (whole.tables <= tables.current) return;

		tables.current = whole.tables;
		onDrawn(whole.sql, run.current, false);
	};

	const ask = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!ready || !prompt.trim() || running) return;

		setRunning(true);
		run.current += 1;
		tables.current = 0;

		const result = await desktop.ai.generate({ prompt, current: existing, notes: aiNotes }, write);

		setRunning(false);

		if (result.ok) {
			onOpenChange(false);
			onDrawn(result.sql, run.current, true);
		} else if (!result.cancelled) {
			notify.error({ title: "The AI could not finish", description: result.message });
		}
	};

	const keys = (event: React.KeyboardEvent<HTMLElement>) => {
		// The canvas has shortcuts of its own on these keys.
		event.stopPropagation();

		if (event.key === "Escape") onOpenChange(false);
	};

	// Enter sends, the way a chat box does, and Shift+Enter starts a new line.
	const sendOnEnter = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;

		event.preventDefault();
		event.currentTarget.form?.requestSubmit();
	};

	const still = useReducedMotion();
	// True from the first frame, since the bar is already a dot by then and
	// the prompt would wrap inside it before the stretch reports its start.
	const [moving, setMoving] = useState(!still);
	const building = existing !== undefined;
	const ready = status?.signedIn === true;
	const { aiTidy, aiNotes } = useCanvasPreferences();
	// The sign-in check takes a moment to answer. The prompt is drawn as if
	// it will pass, since it nearly always does, and swapping a "checking"
	// line for the prompt halfway through the opening made the bar jump.
	const usable = status === undefined || ready;
	const wide = !usable || !building || running || prompt !== "";

	return (
		<motion.section
			role="dialog"
			aria-label="Ask AI"
			onKeyDown={keys}
			initial={still ? false : { width: DOT }}
			animate={{ width: wide ? "100%" : SMALL }}
			transition={still ? { duration: 0 } : STRETCH}
			onAnimationStart={() => setMoving(true)}
			onAnimationComplete={() => setMoving(false)}
			data-moving={moving || undefined}
			className="nodrag nopan pointer-events-auto rounded-3xl shadow-lg"
		>
			<form
				onSubmit={(event) => void ask(event)}
				className="sf-ai-card border border-border bg-popover text-sm text-popover-foreground"
			>
				<div className="grid gap-3 p-2">
					<div className="flex items-start gap-2.5">
						<span
							className="sf-ai-orb size-8 shrink-0"
							data-busy={running || undefined}
							aria-hidden
						/>

						{usable ? (
							<textarea
								aria-label="What do you need?"
								rows={1}
								className="sf-ai-ask field-sizing-content max-h-40 min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1.5 outline-none placeholder:text-muted-foreground disabled:opacity-60"
								placeholder={building ? "Ask AI" : "Say what you are building"}
								value={prompt}
								onChange={(event) => setPrompt(event.target.value)}
								onKeyDown={sendOnEnter}
								disabled={running}
								autoFocus
							/>
						) : (
							<p className="flex-1 py-1.5 text-muted-foreground">
								Claude Code is not signed in on this computer. Open a terminal, run claude, type
								/login, then check again.
							</p>
						)}

						{ready && running && (
							<Button
								type="button"
								variant="outline"
								size="icon-sm"
								aria-label="Stop"
								onClick={() => desktop.ai.cancel()}
							>
								<SquareIcon />
							</Button>
						)}
						{ready && !running && (
							<DropdownMenu>
								<DropdownMenuTrigger
									render={
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											aria-label="AI settings"
											title="AI settings"
										/>
									}
								>
									<Settings2Icon />
								</DropdownMenuTrigger>
								<DropdownMenuContent side="top" align="end" className="w-64">
									<DropdownMenuGroup>
										<DropdownMenuLabel>After each change</DropdownMenuLabel>
										<DropdownMenuCheckboxItem
											checked={aiTidy}
											onCheckedChange={(on) => setCanvasPreference("aiTidy", on)}
										>
											Fix the layout
										</DropdownMenuCheckboxItem>
										<DropdownMenuCheckboxItem
											checked={aiNotes}
											onCheckedChange={(on) => setCanvasPreference("aiNotes", on)}
										>
											Add notes on the tables
										</DropdownMenuCheckboxItem>
									</DropdownMenuGroup>
								</DropdownMenuContent>
							</DropdownMenu>
						)}
						{ready && !running && status.model && (
							<span
								className="shrink-0 py-2 text-xs text-muted-foreground"
								title={status.modelId ?? "The model that writes the draft"}
							>
								{status.model}
							</span>
						)}
						{usable && !running && (
							<Button
								type="submit"
								size="icon-sm"
								aria-label="Draw it"
								title={status?.model ? `Draw it with ${status.model}` : "Draw it"}
								disabled={!ready || !prompt.trim()}
							>
								<ArrowUpIcon />
							</Button>
						)}
						{status && !ready && (
							<Button
								type="button"
								size="sm"
								onClick={() => void desktop.ai.status().then(setStatus)}
							>
								Check again
							</Button>
						)}
					</div>

					{usable && !running && !building && (
						<div className="flex flex-wrap items-center gap-1.5">
							{IDEAS.map((idea) => (
								<Button
									key={idea.label}
									type="button"
									variant="outline"
									size="xs"
									onClick={() => setPrompt(idea.prompt)}
								>
									{idea.label}
								</Button>
							))}
						</div>
					)}
				</div>
			</form>
		</motion.section>
	);
}
