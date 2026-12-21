import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { app } from "electron";

import { SYSTEM, begin, content, paced, parse } from "./ai.js";
import type { AiRequest, AiResult } from "./bridge.js";

// An app started from a launcher gets a shorter PATH than a terminal does,
// so the places Claude Code installs itself are looked in as well.
function executable(): string | undefined {
	const dirs = [
		...(process.env.PATH ?? "").split(delimiter),
		join(homedir(), ".local", "bin"),
		join(homedir(), ".claude", "local"),
		"/usr/local/bin",
		"/opt/homebrew/bin",
	];
	const name = process.platform === "win32" ? "claude.exe" : "claude";

	return dirs.map((dir) => join(dir, name)).find((path) => existsSync(path));
}

// The key variables would move the bill from the plan to an API account
// without a word, so Claude Code is started without them.
function environment(): NodeJS.ProcessEnv {
	const {
		ANTHROPIC_API_KEY: _key,
		ANTHROPIC_AUTH_TOKEN: _token,
		ANTHROPIC_BASE_URL: _url,
		...rest
	} = process.env;

	return { ...rest, CLAUDE_AGENT_SDK_CLIENT_APP: `schemaforge-desktop/${app.getVersion()}` };
}

/**
 * The model to write with: the one set for this app, or failing that the
 * one the person has chosen in Claude Code itself. Claude Code is started
 * without its settings, so its own choice has to be read and handed over.
 */
export function preferredModel(configured: string | undefined): string | undefined {
	if (configured) return configured;

	try {
		const dir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
		const { model } = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")) as {
			model?: unknown;
		};

		return typeof model === "string" && model.trim() ? model.trim() : undefined;
	} catch {
		return undefined;
	}
}

export type NamedModel = { name: string; id?: string };

const named = new Map<string, Promise<NamedModel | undefined>>();

/**
 * What Claude Code calls the model a short name such as `fable` stands
 * for, and what it would pick when none is set. Claude Code is started to
 * ask and is sent nothing to answer, so asking costs nothing on the plan.
 * It is asked once for each name while the app is open.
 */
export function nameOf(model: string | undefined): Promise<NamedModel | undefined> {
	const key = model ?? "";
	const known = named.get(key);

	if (known) return known;

	const asked = ask(model).catch(() => undefined);

	named.set(key, asked);
	void asked.then((answer) => {
		if (!answer) named.delete(key);
	});

	return asked;
}

async function ask(model: string | undefined): Promise<NamedModel | undefined> {
	const path = executable();

	if (!path) return undefined;

	const { query } = await import("@anthropic-ai/claude-agent-sdk");
	const stop = new AbortController();
	const timer = setTimeout(() => stop.abort(), 15_000);
	const nothing = (async function* (): AsyncGenerator<never> {
		await new Promise((done) => stop.signal.addEventListener("abort", done));
	})();

	try {
		const models = await query({
			prompt: nothing,
			options: {
				abortController: stop,
				pathToClaudeCodeExecutable: path,
				env: environment(),
				cwd: app.getPath("temp"),
				model,
				tools: [],
				mcpServers: {},
				strictMcpConfig: true,
				settingSources: [],
				persistSession: false,
			},
		}).supportedModels();

		const picked = models.find((each) => each.value === (model ?? "default"));
		const id = picked?.resolvedModel ?? models.find((each) => each.resolvedModel === model)?.value;

		if (!id) return model ? { name: model } : undefined;

		// The default row is named "Default", which says nothing, so the
		// row that names the same model outright is read instead.
		const plain = models.find((each) => each.resolvedModel === id && each.value !== "default");

		return { name: plain?.displayName ?? id, id };
	} finally {
		clearTimeout(timer);
		stop.abort();
	}
}

export function signedIn(): Promise<{ plan?: string } | undefined> {
	const path = executable();

	if (!path) return Promise.resolve(undefined);

	return new Promise((done) => {
		execFile(path, ["auth", "status"], { env: environment(), timeout: 10_000 }, (error, stdout) => {
			if (error) return done(undefined);

			try {
				const status = JSON.parse(stdout) as { loggedIn?: boolean; subscriptionType?: string };

				done(status.loggedIn ? { plan: status.subscriptionType } : undefined);
			} catch {
				done(undefined);
			}
		});
	});
}

export async function generate(
	request: AiRequest,
	model: string | undefined,
	onText: (sql: string) => void,
): Promise<AiResult> {
	const { query } = await import("@anthropic-ai/claude-agent-sdk");
	const mine = begin();
	const text = paced(onText);
	let written = "";

	try {
		const session = query({
			prompt: content(request),
			options: {
				abortController: mine,
				pathToClaudeCodeExecutable: executable(),
				env: environment(),
				cwd: app.getPath("temp"),
				model,
				systemPrompt: SYSTEM,
				// A schema is written, not worked out with tools, so Claude Code
				// gets none, reads no settings and keeps no record of the chat.
				tools: [],
				mcpServers: {},
				strictMcpConfig: true,
				settingSources: [],
				persistSession: false,
				maxTurns: 1,
				includePartialMessages: true,
			},
		});

		for await (const message of session) {
			if (message.type === "stream_event") {
				const { event } = message;

				if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
					written += event.delta.text;
					text.set(written);
				}
			}

			if (message.type === "result") {
				if (message.subtype !== "success") {
					return { ok: false, cancelled: false, message: message.errors.join(" ") };
				}

				if (message.is_error) return { ok: false, cancelled: false, message: message.result };

				return { ok: true, ...parse(message.result) };
			}
		}

		return { ok: false, cancelled: false, message: "Claude Code ended without an answer." };
	} catch (error) {
		if (mine.signal.aborted) return { ok: false, cancelled: true, message: "Cancelled." };

		return {
			ok: false,
			cancelled: false,
			message: error instanceof Error ? error.message : "Claude Code could not run.",
		};
	} finally {
		text.stop();
	}
}
