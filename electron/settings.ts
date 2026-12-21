import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { app } from "electron";

type ConfigFile = {
	grpcAddress?: string;
	protoDir?: string;
	claudeCodeModel?: string;
};

export type Settings = {
	grpcAddress: string;
	protoDir: string;
	sessionSecret: string;
	/** Left unset, Claude Code picks the model the plan defaults to. */
	claudeCodeModel?: string;
};

function configFile(): ConfigFile {
	const path = join(app.getPath("userData"), "config.json");

	if (!existsSync(path)) return {};

	try {
		return JSON.parse(readFileSync(path, "utf8")) as ConfigFile;
	} catch {
		throw new Error(`${path} is not valid JSON.`);
	}
}

// The secret seals the session cookie, so each install makes its own and a
// copy of the app never carries one that someone else also holds.
function sessionSecret(): string {
	const path = join(app.getPath("userData"), "session-secret");

	if (existsSync(path)) return readFileSync(path, "utf8").trim();

	const secret = randomBytes(48).toString("base64");

	mkdirSync(app.getPath("userData"), { recursive: true });
	writeFileSync(path, secret, { mode: 0o600 });

	return secret;
}

export function loadSettings(): Settings {
	const file = configFile();

	return {
		grpcAddress: process.env.SCHEMAFORGE_GRPC_ADDRESS ?? file.grpcAddress ?? "127.0.0.1:50051",
		protoDir: resolve(
			process.env.SCHEMAFORGE_PROTO_DIR ?? file.protoDir ?? join(app.getAppPath(), "proto"),
		),
		sessionSecret: sessionSecret(),
		claudeCodeModel: file.claudeCodeModel,
	};
}
