import type { McpRemoteTool } from "./client";

const tools: McpRemoteTool[] = [
	{
		name: "lookup_order",
		description: "Look up an order.",
		inputSchema: {
			type: "object",
			properties: { orderId: { type: "string" } },
			required: ["orderId"],
			additionalProperties: false,
		},
	},
	{
		name: "create_ticket",
		description: "Create a ticket.",
		inputSchema: {
			type: "object",
			properties: { subject: { type: "string" }, body: { type: "string" } },
			required: ["subject", "body"],
			additionalProperties: false,
		},
	},
];

export const fixtureServer = {
	id: "orders",
	name: "Order service",
	url: "https://example.test/mcp",
	headers: { Authorization: "Bearer private-token" },
	timeoutMs: 1000,
};

type Call = { name: string; arguments: unknown };
type FixtureOptions = {
	format?: "json" | "sse";
	paginate?: boolean;
	delayMs?: number;
	hang?: boolean;
	failure?: "rpc" | "http" | "tool";
	tools?: McpRemoteTool[];
};

export function createMcpFixture(opts: FixtureOptions = {}) {
	const calls: Call[] = [];
	const requests: Array<{ method: string; headers: Headers; id?: number }> = [];
	const catalog = (opts.tools ?? tools).map((tool) => ({
		...tool,
		description: tool.description ?? undefined,
	}));
	const fetch = async (_url: string, init: RequestInit): Promise<Response> => {
		const { method, id, params } = JSON.parse(String(init.body));
		const headers = new Headers(init.headers);
		requests.push({ method, id, headers });
		const reply = (result: unknown, error?: object) => {
			const body = JSON.stringify({ jsonrpc: "2.0", id, result, error });
			const headers = new Headers();
			if (method === "initialize")
				headers.set("Mcp-Session-Id", "test-session");
			if (opts.format !== "sse") {
				headers.set("Content-Type", "application/json");
				return new Response(body, { headers });
			}
			headers.set("Content-Type", "text/event-stream; charset=utf-8");
			const stream = new ReadableStream({
				start(controller) {
					const encoder = new TextEncoder();
					controller.enqueue(
						encoder.encode(
							': ping\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\nevent: message\r\ndata: ',
						),
					);
					controller.enqueue(encoder.encode(body.slice(0, 10)));
					controller.enqueue(encoder.encode(`${body.slice(10)}\r\n\r\n`));
					// Keep the stream open until the client consumes its response.
				},
			});
			return new Response(stream, { headers });
		};
		if (method === "initialize") {
			return reply({
				protocolVersion: "2025-06-18",
				capabilities: { tools: {} },
				serverInfo: { name: "fixture", version: "1" },
			});
		}
		if (headers.get("Mcp-Session-Id") !== "test-session")
			return new Response(null, { status: 400 });
		if (method === "notifications/initialized")
			return new Response(null, { status: 202 });
		if (method === "tools/list") {
			if (!opts.paginate) return reply({ tools: catalog });
			return params.cursor === "second"
				? reply({ tools: catalog.slice(1) })
				: reply({ tools: catalog.slice(0, 1), nextCursor: "second" });
		}
		if (method !== "tools/call") throw new Error("Unexpected MCP method");
		calls.push(params);
		if (opts.hang) {
			await new Promise((_, reject) =>
				init.signal?.addEventListener("abort", () =>
					reject(init.signal?.reason),
				),
			);
		}
		if (opts.delayMs)
			await new Promise((resolve) => setTimeout(resolve, opts.delayMs));
		if (opts.failure === "http")
			return new Response("private-token", { status: 500 });
		if (opts.failure === "rpc")
			return reply(undefined, { code: -32000, message: "private-token" });
		if (opts.failure === "tool")
			return reply({
				isError: true,
				content: [{ type: "text", text: "Order not found" }],
			});
		return reply({
			content: [
				{ type: "text", text: "Order found" },
				{ type: "text", text: "Shipped" },
			],
			structuredContent: { status: "shipped" },
		});
	};
	return { fetch, calls, requests };
}
