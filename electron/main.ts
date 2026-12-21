import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, session, shell } from "electron";
import type { IpcMainInvokeEvent } from "electron";

import { cancel } from "./ai.js";
import { generate, nameOf, preferredModel, signedIn } from "./claude-code.js";
import type { AiRequest, AiResult, AiStatus } from "./bridge.js";
import { loadSettings } from "./settings.js";
import type { Settings } from "./settings.js";
import { signInWithGoogle } from "./google.js";
import { ORIGIN, registerScheme, servePages } from "./pages.js";

// The main process renders pages and is never the busy one, so its V8 is
// told to keep compiled code small. The window's own V8 is left alone.
setFlagsFromString("--optimize-for-size");

registerScheme();

const measuring = process.env.SCHEMAFORGE_METRICS === "1";

let window: BrowserWindow | undefined;

function createWindow(): void {
	window = new BrowserWindow({
		width: 1440,
		height: 900,
		minWidth: 720,
		minHeight: 480,
		show: false,
		autoHideMenuBar: true,
		backgroundColor: nativeTheme.shouldUseDarkColors ? "#1e1e2e" : "#ffffff",
		webPreferences: {
			preload: join(import.meta.dirname, "preload.cjs"),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			spellcheck: false,
			webgl: false,
			devTools: !app.isPackaged,
		},
	});

	window.once("ready-to-show", () => {
		if (!measuring) window?.show();
	});
	window.on("closed", () => {
		window = undefined;
	});

	const leave = (url: string) => {
		if (/^https?:\/\//.test(url)) void shell.openExternal(url);
	};

	window.webContents.setWindowOpenHandler(({ url }) => {
		leave(url);

		return { action: "deny" };
	});
	window.webContents.on("will-navigate", (event, url) => {
		if (url.startsWith(`${ORIGIN}/`)) return;

		event.preventDefault();

		if (window && new URL(url).hostname === "accounts.google.com") {
			void signInWithGoogle(url, window).then((handled) => {
				if (!handled) leave(url);
			});
			return;
		}

		leave(url);
	});

	void window.loadURL(`${ORIGIN}/`);

	if (measuring) window.webContents.once("did-finish-load", () => setTimeout(report, 6000));
}

// Linux counts shared pages once per process in the working set, which makes
// the sum look far bigger than it is, so the proportional share is read there.
function megabytes(metric: Electron.ProcessMetric): number {
	if (process.platform === "linux") {
		const rollup = readFileSync(`/proc/${metric.pid}/smaps_rollup`, "utf8");

		return Number(/^Pss:\s+(\d+)/m.exec(rollup)?.[1] ?? 0) / 1024;
	}

	return metric.memory.workingSetSize / 1024;
}

function report(): void {
	let total = 0;

	for (const metric of app.getAppMetrics()) {
		const used = megabytes(metric);

		total += used;
		console.log(`${(metric.name ?? metric.type).padEnd(28)} ${used.toFixed(0)} MB`);
	}

	console.log(`${"total".padEnd(28)} ${total.toFixed(0)} MB`);
	console.log(`main heap ${(process.memoryUsage().heapUsed / 1048576).toFixed(0)} MB`);
	app.quit();
}

function registerAi(settings: Settings): void {
	const ours = (event: IpcMainInvokeEvent) =>
		event.senderFrame?.url.startsWith(`${ORIGIN}/`) === true;

	ipcMain.handle("ai:status", async (event): Promise<AiStatus | undefined> => {
		if (!ours(event)) return undefined;

		const account = await signedIn();

		const model = preferredModel(settings.claudeCodeModel);
		const exact = account ? await nameOf(model) : undefined;

		return {
			signedIn: account !== undefined,
			plan: account?.plan,
			model: exact?.name ?? model,
			modelId: exact?.id,
		};
	});

	ipcMain.handle("ai:generate", async (event, request: AiRequest): Promise<AiResult> => {
		if (!ours(event) || typeof request?.prompt !== "string" || !request.prompt.trim()) {
			return { ok: false, cancelled: false, message: "Nothing to ask." };
		}

		if (!(await signedIn())) {
			return { ok: false, cancelled: false, message: "Sign in to Claude Code first." };
		}

		return generate(request, preferredModel(settings.claudeCodeModel), (sql) => {
			if (!event.sender.isDestroyed()) event.sender.send("ai:text", sql);
		});
	});

	ipcMain.on("ai:cancel", () => cancel());
}

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", () => {
		if (window?.isMinimized()) window.restore();
		window?.focus();
	});

	app.on("window-all-closed", () => app.quit());

	void app.whenReady().then(async () => {
		if (process.platform !== "darwin") Menu.setApplicationMenu(null);

		session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) =>
			allow(permission === "clipboard-sanitized-write"),
		);

		try {
			const settings = loadSettings();

			await servePages(settings);
			registerAi(settings);
			createWindow();
		} catch (error) {
			dialog.showErrorBox(
				"SchemaForge could not start",
				error instanceof Error ? error.message : String(error),
			);
			app.quit();
		}
	});
}
