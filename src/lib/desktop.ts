import { useSyncExternalStore } from "react";

export type AiStatus = {
	signedIn: boolean;
	/** The plan Claude Code is signed in on, such as `max` or `team`. */
	plan?: string;
	/** The model a draft is written by, as Claude Code names it, such as `Fable 5.2`. */
	model?: string;
	/** The same model by its full id, such as `claude-fable-5-2`. */
	modelId?: string;
};

export type AiRequest = {
	prompt: string;
	/** An outline of the tables on the canvas, for a request that builds on them. */
	current?: string;
	/** Whether to ask for notes on the diagram that say what the tables are for. */
	notes?: boolean;
};

export type AiResult =
	{ ok: true; name: string; sql: string } | { ok: false; cancelled: boolean; message: string };

export type DesktopBridge = {
	ai: {
		status: () => Promise<AiStatus>;
		generate: (request: AiRequest, onText: (sql: string) => void) => Promise<AiResult>;
		cancel: () => void;
	};
};

declare global {
	interface Window {
		schemaforgeDesktop?: DesktopBridge;
	}
}

const subscribe = () => () => {};

/**
 * What the desktop app adds to the page, and nothing in a browser.
 *
 * The server says nothing, so the first paint matches a browser's and the
 * desktop parts come in after it.
 */
export function useDesktop(): DesktopBridge | undefined {
	return useSyncExternalStore(
		subscribe,
		() => window.schemaforgeDesktop,
		() => undefined,
	);
}
