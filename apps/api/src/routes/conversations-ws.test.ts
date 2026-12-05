import { describe, expect, it } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { signWidgetToken } from "../lib/widget-token";
import type { AppEnv } from "../types";
import { conversationsApp } from "./conversations";

const SECRET = "ws-route-test-secret";

function makeApp() {
	const forwarded: string[] = [];
	const doNs = {
		idFromName: (name: string) => name,
		get: () => ({
			fetch: async (req: Request) => {
				forwarded.push(new URL(req.url).searchParams.get("conversationId") ?? "");
				return new Response("upgraded");
			},
		}),
	};
	const app = new OpenAPIHono<AppEnv>();
	app.use("*", async (c, next) => {
		// biome-ignore lint/suspicious/noExplicitAny: partial env, no DATABASE_URL on purpose
		(c as any).env = { BETTER_AUTH_SECRET: SECRET, CONVERSATION: doNs };
		return next();
	});
	app.route("/conversations", conversationsApp);
	return { app, forwarded };
}

const upgrade = { headers: { Upgrade: "websocket" } };

describe("GET /conversations/:id/ws with a conversation-bound token", () => {
	it("forwards to the DO without touching the database", async () => {
		const { app, forwarded } = makeApp();
		const token = await signWidgetToken(SECRET, {
			visitorId: "v1",
			agentId: "a1",
			conversationId: "c1",
		});
		const res = await app.request(`/conversations/c1/ws?token=${token}`, upgrade);
		expect(await res.text()).toBe("upgraded");
		expect(forwarded).toEqual(["c1"]);
	});

	it("rejects a token bound to a different conversation", async () => {
		const { app, forwarded } = makeApp();
		const token = await signWidgetToken(SECRET, {
			visitorId: "v1",
			agentId: "a1",
			conversationId: "c1",
		});
		const res = await app.request(`/conversations/c2/ws?token=${token}`, upgrade);
		expect(res.status).toBe(403);
		expect(forwarded).toEqual([]);
	});
});
