import { createServer } from "node:http";
import type { Server } from "node:http";
import { shell } from "electron";
import type { BrowserWindow } from "electron";

import { ORIGIN } from "./pages.js";

const WAIT = 5 * 60 * 1000;

const DONE = `<!doctype html><meta charset="utf-8"><title>SchemaForge</title>
<body style="font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0">
<p>Almost there. Close this tab and go back to SchemaForge.</p>`;

let waiting: (() => void) | undefined;

/** Where Google will send the browser back, when that is this computer. */
function landing(consent: string): URL | undefined {
	const target = new URL(consent).searchParams.get("redirect_uri");

	if (!target) return undefined;

	const url = new URL(target);
	const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);

	return local ? url : undefined;
}

function listen(host: string, port: number, server: Server): Promise<boolean> {
	return new Promise((done) => {
		server.once("error", () => done(false));
		server.listen(port, host, () => done(true));
	});
}

/**
 * Sign in with Google through the person's own browser.
 *
 * Google refuses to show its sign-in inside an app's window, and it only
 * sends the answer to the address the backend registered. So the consent
 * page opens in the browser, and for those few minutes the app listens on
 * that one local address to catch the answer and carry it into the window.
 *
 * @returns false when the link is not one this can finish, so the caller
 *   deals with it some other way.
 */
export async function signInWithGoogle(consent: string, window: BrowserWindow): Promise<boolean> {
	const back = landing(consent);

	if (!back) return false;

	waiting?.();

	const servers: Server[] = [];
	const timer = setTimeout(() => stop(), WAIT);
	const stop = () => {
		clearTimeout(timer);
		for (const server of servers) server.close();
		waiting = undefined;
	};
	const failed = (reason: string) => {
		stop();
		if (!window.isDestroyed()) {
			void window.loadURL(`${ORIGIN}/login?error=${encodeURIComponent(reason)}`);
		}
	};

	const answer = (search: string) => {
		stop();
		if (window.isDestroyed()) return;

		void window.loadURL(`${ORIGIN}${back.pathname}${search}`);
		if (window.isMinimized()) window.restore();
		window.focus();
	};

	// A browser may reach "localhost" over either address family, so both
	// are listened on and one of them not being there is fine.
	const port = Number(back.port || 80);
	const open = await Promise.all(
		["127.0.0.1", "::1"].map((host) => {
			const server = createServer((req, res) => {
				const url = new URL(req.url ?? "/", back);

				if (url.pathname !== back.pathname) {
					res.writeHead(404).end();
					return;
				}

				res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(DONE);
				answer(url.search);
			});

			servers.push(server);

			return listen(host, port, server);
		}),
	);

	if (!open.some(Boolean)) {
		failed(
			`Port ${port} is in use, and Google sends the sign-in back there. Close what is using it and try again.`,
		);
		return true;
	}

	waiting = stop;
	void shell.openExternal(consent);

	return true;
}
