import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

type Kept = Record<string, { value: string; expires?: number }>;

const path = () => join(app.getPath("userData"), "cookies.json");

let kept: Kept | undefined;

function all(): Kept {
	if (kept) return kept;

	try {
		kept = existsSync(path()) ? (JSON.parse(readFileSync(path(), "utf8")) as Kept) : {};
	} catch {
		kept = {};
	}

	return kept;
}

export function cookieHeader(): string | undefined {
	const live = Object.entries(all()).filter(
		([, cookie]) => cookie.expires === undefined || cookie.expires > Date.now(),
	);

	return live.length > 0
		? live.map(([name, { value }]) => `${name}=${value}`).join("; ")
		: undefined;
}

function expiry(attributes: string[]): number | undefined {
	for (const attribute of attributes) {
		const [name = "", value = ""] = attribute.trim().split("=");

		if (name.toLowerCase() === "max-age") return Date.now() + Number(value) * 1000;
		if (name.toLowerCase() === "expires") return Date.parse(value);
	}

	return undefined;
}

export function keepCookies(setCookies: string[]): void {
	if (setCookies.length === 0) return;

	const cookies = all();

	for (const line of setCookies) {
		const [pair = "", ...attributes] = line.split(";");
		const at = pair.indexOf("=");
		const name = pair.slice(0, at).trim();
		const value = pair.slice(at + 1).trim();
		const expires = expiry(attributes);

		if (!value || (expires !== undefined && expires <= Date.now())) delete cookies[name];
		else cookies[name] = { value, expires };
	}

	writeFileSync(path(), JSON.stringify(cookies), { mode: 0o600 });
}
