// Pure route test — no database involved.
import { describe, expect, it } from "bun:test";
import type { Bindings } from "../types";
import { authProvidersApp } from "./auth-providers";

async function providers(env: Partial<Bindings>) {
	const res = await authProvidersApp.request("/", {}, env as Bindings);
	expect(res.status).toBe(200);
	return (await res.json()) as unknown;
}

describe("GET /auth-providers", () => {
	it("offers Google when both credentials are set", async () => {
		expect(
			await providers({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" }),
		).toEqual({ google: true });
	});

	it("hides Google when a credential is missing", async () => {
		expect(await providers({ GOOGLE_CLIENT_ID: "id" })).toEqual({ google: false });
		expect(await providers({})).toEqual({ google: false });
	});
});
