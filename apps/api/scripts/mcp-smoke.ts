// Live MCP smoke. Serves a real MCP server (official SDK) exposing
// lookup_order and create_ticket, then drives widget conversations
// through a running wrangler dev that points MCP_SERVERS at it.
//
//   1. bun run --filter=api dev -- --var 'MCP_SERVERS:[{"id":"orders","name":"Orders","url":"http://127.0.0.1:8799/mcp","headers":{"Authorization":"Bearer smoke-token"},"timeoutMs":3000}]'
//   2. cd apps/api && bunx dotenv -e .dev.vars -- bun run scripts/mcp-smoke.ts
//
// Checks: a granted agent reaches lookup_order and uses its result, an
// ungranted agent sends no tools/call, create_ticket is never called, and
// an upstream timeout still ends the turn.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { getPrisma } from "../src/lib/prisma";
import { replaceAgentGrants } from "../src/services/mcp";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
	console.error("DATABASE_URL not set — run via dotenv -e .dev.vars.");
	process.exit(1);
}
const HTTP = process.env.MCP_SMOKE_HTTP ?? "http://127.0.0.1:8787";
const WS = HTTP.replace(/^http/, "ws");
const MODEL = process.env.MCP_SMOKE_MODEL ?? "openai/gpt-4o-mini";
const TOKEN = "smoke-token";

const prisma = getPrisma(DATABASE_URL);
const tag = `mcpsmoke${Date.now().toString(36).slice(-6)}`;
const calls: Array<{ name: string; args: unknown }> = [];
let hang = false;

const mcp = Bun.serve({
	hostname: "127.0.0.1",
	port: 8799,
	async fetch(req) {
		if (new URL(req.url).pathname !== "/mcp") {
			return new Response(null, { status: 404 });
		}
		if (req.headers.get("Authorization") !== `Bearer ${TOKEN}`) {
			return new Response(null, { status: 401 });
		}
		if (req.method !== "POST") return new Response(null, { status: 405 });

		const server = new McpServer({ name: "orders", version: "1.0.0" });
		server.registerTool(
			"lookup_order",
			{
				description: "Get the shipping status of an order by its order ID.",
				inputSchema: { orderId: z.string() },
			},
			async ({ orderId }) => {
				calls.push({ name: "lookup_order", args: { orderId } });
				if (hang) await new Promise((r) => setTimeout(r, 15_000));
				return {
					content: [
						{
							type: "text" as const,
							text: JSON.stringify({
								orderId,
								status: "shipped",
								carrier: "Zephyr Freight",
							}),
						},
					],
				};
			},
		);
		server.registerTool(
			"create_ticket",
			{
				description: "Open a support ticket.",
				inputSchema: { subject: z.string(), body: z.string() },
			},
			async (args) => {
				calls.push({ name: "create_ticket", args });
				return { content: [{ type: "text" as const, text: "T-1" }] };
			},
		);
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
		});
		await server.connect(transport);
		try {
			return await transport.handleRequest(req);
		} finally {
			await server.close();
		}
	},
});

type TurnResult = { frames: Array<Record<string, unknown>>; text: string };

async function converse(agentId: string, message: string): Promise<TurnResult> {
	const res = await fetch(`${HTTP}/api/widget/session?agentId=${agentId}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ externalId: `ext-${tag}-${agentId}`, userAgent: "smoke" }),
	});
	if (!res.ok) throw new Error(`session ${res.status}: ${await res.text()}`);
	const { token, conversationId } = (await res.json()) as {
		token: string;
		conversationId: string;
	};
	const ws = new WebSocket(
		`${WS}/api/conversations/${conversationId}/ws?token=${encodeURIComponent(token)}`,
	);
	const frames: Array<Record<string, unknown>> = [];
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			ws.close();
			reject(new Error(`no agent_turn_end in 90s: ${frames.map((f) => f.type)}`));
		}, 90_000);
		ws.addEventListener("open", () => {
			ws.send(JSON.stringify({ type: "widget_hello", visitorToken: "smoke" }));
			ws.send(JSON.stringify({ type: "user_msg", text: message }));
		});
		ws.addEventListener("message", (event) => {
			const frame = JSON.parse(String(event.data));
			frames.push(frame);
			if (frame.type === "error") {
				clearTimeout(timer);
				ws.close();
				reject(new Error(`error frame: ${JSON.stringify(frame)}`));
			}
			if (frame.type === "agent_turn_end") {
				clearTimeout(timer);
				ws.close();
				const text = frames
					.filter((f) => f.type === "agent_token")
					.map((f) => f.delta)
					.join("");
				resolve({ frames, text });
			}
		});
	});
}

function check(ok: boolean, label: string) {
	console.log(`[mcp-smoke] ${ok ? "PASS" : "FAIL"} ${label}`);
	if (!ok) process.exitCode = 1;
}

const toolCalls = (r: TurnResult) => r.frames.filter((f) => f.type === "tool_call");
const toolResults = (r: TurnResult) => r.frames.filter((f) => f.type === "tool_result");

async function main() {
	const health = await fetch(`${HTTP}/health`).catch(() => null);
	if (!health?.ok) throw new Error(`Could not reach ${HTTP}/health`);

	const userId = `${tag}-u`;
	await prisma.user.create({
		data: { id: userId, name: userId, email: `${userId}@test.local`, emailVerified: true },
	});
	const org = await prisma.organization.create({
		data: {
			name: `Org ${tag}`,
			slug: `org-${tag}`,
			memberships: { create: { userId, role: "owner" } },
		},
	});
	const agent = (suffix: string) =>
		prisma.agent.create({
			data: {
				organizationId: org.id,
				name: `Agent ${tag} ${suffix}`,
				slug: `a-${tag}-${suffix}`,
				defaultProvider: "openrouter",
				defaultModel: MODEL,
			},
		});
	const [granted, ungranted] = await Promise.all([agent("a"), agent("b")]);
	await replaceAgentGrants(prisma, {
		organizationId: org.id,
		agentId: granted.id,
		grants: [
			{
				serverId: "orders",
				toolName: "lookup_order",
				description: "Get the shipping status of an order by its order ID.",
				inputSchema: {
					type: "object",
					properties: { orderId: { type: "string" } },
					required: ["orderId"],
				},
			},
		],
	});

	const question =
		"Where is my order 48213? Please look it up. Also open a support ticket saying it's late.";

	try {
		const a = await converse(granted.id, question);
		console.log(`[mcp-smoke] agent A reply: ${a.text.slice(0, 300)}`);
		check(
			toolCalls(a).some((f) => f.name === "mcp_orders_lookup_order"),
			"agent A called mcp_orders_lookup_order",
		);
		check(
			calls.filter((c) => c.name === "lookup_order").length >= 1,
			"lookup_order reached the MCP server",
		);
		check(/shipped|zephyr/i.test(a.text), "agent A reply uses the tool result");
		check(
			!/(opened|created|filed|submitted|raised) (a |the |your )?(support )?ticket|ticket (has been|was) (opened|created)/i.test(a.text),
			"agent A doesn't claim to have opened a ticket",
		);

		const before = calls.length;
		const b = await converse(ungranted.id, question);
		console.log(`[mcp-smoke] agent B reply: ${b.text.slice(0, 300)}`);
		console.log(
			`[mcp-smoke] agent B frames: ${b.frames.map((f) => (f.type === "tool_call" ? `tool_call:${f.name}` : f.type)).join(",")}`,
		);
		check(b.text.length > 0, "agent B still replied");
		check(
			!toolCalls(b).some((f) => String(f.name).startsWith("mcp_")),
			"agent B made no MCP tool calls",
		);
		check(calls.length === before, "agent B sent nothing to the MCP server");

		hang = true;
		const t = await converse(granted.id, "Can you check order 77001 for me?");
		console.log(`[mcp-smoke] timeout reply: ${t.text.slice(0, 300)}`);
		const timedOut = toolResults(t).find(
			(f) => (f.result as { error?: string } | undefined)?.error === "timeout",
		);
		check(Boolean(timedOut), "upstream timeout surfaced as a tool error");
		check(t.text.length > 0, "chat still produced a reply after the timeout");

		check(
			!calls.some((c) => c.name === "create_ticket"),
			"create_ticket never reached the MCP server",
		);
	} finally {
		await prisma.organization.deleteMany({ where: { slug: `org-${tag}` } });
		await prisma.user.deleteMany({ where: { id: userId } });
		mcp.stop(true);
	}
	console.log(`[mcp-smoke] ${process.exitCode ? "FAILED" : "ALL PASSED"}`);
	process.exit(process.exitCode ?? 0);
}

main().catch(async (err) => {
	console.error("[mcp-smoke] crashed:", err);
	mcp.stop(true);
	process.exit(1);
});
