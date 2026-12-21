import { getCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { getIronSession } from "iron-session";

import { env } from "../env";

export type Tokens = { token: string; refreshToken: string };

/** How the person signed in. The backend does not say, so the cookie remembers. */
export type SignInMethod = "google" | "password";

type SessionData = Partial<Tokens> & {
	pending?: string;
	via?: SignInMethod;
	/** Where a sign-in through Google goes once Google has sent the browser back. */
	next?: string;
};

const THIRTY_DAYS = 60 * 60 * 24 * 30;

/**
 * The visitor's session, sealed into a cookie. Each request reads its own,
 * so two people in two browsers never share a token, and the tokens never
 * reach the page: the cookie is encrypted and the browser cannot read it.
 */
export function session() {
	const request = getRequest();
	let current = open.get(request);

	if (!current) {
		current = read();
		open.set(request, current);
	}

	return current;
}

// Reading the cookie again gives back what the browser sent, not what this
// request has saved since. A renewed token pair has to reach the calls that
// follow it in the same request, so each request keeps the one session.
const open = new WeakMap<Request, ReturnType<typeof read>>();

async function read() {
	const data = await getIronSession<SessionData>(
		{ read: getCookie, write: setCookie },
		{
			cookieName: "schemaforge-session",
			password: env.SCHEMAFORGE_SESSION_SECRET,
			ttl: THIRTY_DAYS,
			cookieOptions: { httpOnly: true, sameSite: "lax", secure: import.meta.env.PROD, path: "/" },
		},
	);

	return {
		data,
		update: async (changes: SessionData) => {
			Object.assign(data, changes);
			await data.save();
		},
		clear: async () => data.destroy(),
	};
}
