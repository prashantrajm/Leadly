import { describe, expect, it } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { signObserverToken, signWidgetToken } from "../lib/widget-token";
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

describe("GET /conversations/:id/ws?role=observer", () => {
	const connect = (app: ReturnType<typeof makeApp>["app"], query: string) =>
		app.request(`/conversations/c1/ws?role=observer${query}`, upgrade);

	it("forwards with a token issued for this conversation", async () => {
		const { app, forwarded } = makeApp();
		const token = await signObserverToken(SECRET, {
			userId: "u1",
			conversationId: "c1",
		});
		const res = await connect(app, `&token=${token}`);
		expect(res.status).toBe(200);
		expect(forwarded).toEqual(["c1"]);
	});

	it("rejects missing, made-up and visitor tokens", async () => {
		const { app, forwarded } = makeApp();
		const visitorToken = await signWidgetToken(SECRET, {
			visitorId: "v1",
			agentId: "a1",
			conversationId: "c1",
		});
		for (const query of ["", "&token=stub-c1", `&token=${visitorToken}`]) {
			expect((await connect(app, query)).status).toBe(401);
		}
		expect(forwarded).toEqual([]);
	});

	it("rejects expired tokens and tokens for another conversation", async () => {
		const { app, forwarded } = makeApp();
		const expired = await signObserverToken(
			SECRET,
			{ userId: "u1", conversationId: "c1" },
			() => 0,
		);
		const other = await signObserverToken(SECRET, {
			userId: "u1",
			conversationId: "c2",
		});
		expect((await connect(app, `&token=${expired}`)).status).toBe(401);
		expect((await connect(app, `&token=${other}`)).status).toBe(403);
		expect(forwarded).toEqual([]);
	});

	it("doesn't let an observer token open the visitor socket", async () => {
		const { app, forwarded } = makeApp();
		const token = await signObserverToken(SECRET, {
			userId: "u1",
			conversationId: "c1",
		});
		const res = await app.request(`/conversations/c1/ws?token=${token}`, upgrade);
		expect(res.status).toBe(401);
		expect(forwarded).toEqual([]);
	});
});
