import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { app, protocol } from "electron";

import { cookieHeader, keepCookies } from "./cookies.js";
import type { Settings } from "./settings.js";

type FetchHandler = { fetch: (request: Request) => Promise<Response> | Response };

export const ORIGIN = "app://schemaforge";

// Node gives a scheme of our own no origin, and the page code builds its
// links from one, so inside this process the same address is spelled as
// http. Nothing listens on it.
const INSIDE = "http://schemaforge";

const inward = (url: string) => (url.startsWith(ORIGIN) ? INSIDE + url.slice(ORIGIN.length) : url);
const outward = (url: string) => (url.startsWith(INSIDE) ? ORIGIN + url.slice(INSIDE.length) : url);

const TYPES: Record<string, string> = {
	".css": "text/css; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".ico": "image/x-icon",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json",
	".map": "application/json",
	".png": "image/png",
	".svg": "image/svg+xml",
	".txt": "text/plain; charset=utf-8",
	".woff": "font/woff",
	".woff2": "font/woff2",
};

/**
 * Tell Chromium the app's own scheme is a real origin.
 *
 * This has to run before the app is ready, and without it the page would
 * get no localStorage, no fetch and no secure-context features.
 */
export function registerScheme(): void {
	protocol.registerSchemesAsPrivileged([
		{
			scheme: "app",
			privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
		},
	]);
}

function staticFile(clientDir: string, pathname: string): string | undefined {
	let decoded: string;

	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return undefined;
	}

	const path = normalize(join(clientDir, decoded));

	if (!path.startsWith(clientDir + sep)) return undefined;

	return statSync(path, { throwIfNoEntry: false })?.isFile() ? path : undefined;
}

export async function servePages(settings: Settings): Promise<void> {
	const clientDir = join(app.getAppPath(), "dist", "client");
	const entry = join(app.getAppPath(), "dist", "server", "server.js");

	const shell = join(clientDir, "_shell.html");

	if (!existsSync(entry) || !existsSync(shell))
		throw new Error('The pages are not built. Run "npm run build" first.');

	// The server code checks these once, as its module loads, so they have
	// to be in place before the import below.
	process.env.NODE_ENV = "production";
	process.env.SCHEMAFORGE_GRPC_ADDRESS = settings.grpcAddress;
	process.env.SCHEMAFORGE_PROTO_DIR = settings.protoDir;
	process.env.SCHEMAFORGE_SESSION_SECRET = settings.sessionSecret;

	const { default: handler } = (await import(pathToFileURL(entry).href)) as {
		default: FetchHandler;
	};

	protocol.handle("app", async (request) => {
		const { pathname } = new URL(request.url);
		const file = request.method === "GET" ? staticFile(clientDir, pathname) : undefined;

		if (file) {
			return new Response(Readable.toWeb(createReadStream(file)) as unknown as ReadableStream, {
				headers: {
					"content-type": TYPES[extname(file)] ?? "application/octet-stream",
					"cache-control": pathname.startsWith("/assets/")
						? "public, max-age=31536000, immutable"
						: "no-cache",
				},
			});
		}

		// Every page opens from the one prebuilt shell and draws itself in the
		// window. Drawing it here first would load the whole canvas into this
		// process too, and keep it there for as long as the app is open.
		if (request.method === "GET" && request.headers.get("accept")?.includes("text/html")) {
			return new Response(Readable.toWeb(createReadStream(shell)) as unknown as ReadableStream, {
				headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
			});
		}

		// Chromium keeps no cookies for a scheme of our own, so the sign-in
		// cookie lives here, goes out with each request and never reaches
		// the page.
		const headers = new Headers(request.headers);
		const cookie = cookieHeader();
		if (cookie) headers.set("cookie", cookie);

		// Electron drops the headers that say where a request came from, and
		// the page code refuses a form post without them. Only this app's
		// own window can reach this scheme, so the answer is always the same.
		headers.set("sec-fetch-site", "same-origin");

		const response = await handler.fetch(
			new Request(inward(request.url), {
				method: request.method,
				headers,
				body: request.body,
				duplex: "half",
				redirect: "manual",
				signal: request.signal,
			} as RequestInit),
		);

		keepCookies(response.headers.getSetCookie());

		const out = new Headers(response.headers);
		out.delete("set-cookie");

		const location = out.get("location");
		if (location) out.set("location", outward(location));

		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: out,
		});
	});
}
