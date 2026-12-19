import { expect, it } from "bun:test";
import { callTool, listTools } from "./client";
import { createMcpFixture, fixtureServer } from "./test-fixture";

const args = { orderId: "123" };

for (const format of ["json", "sse"] as const) {
	it(`initializes, negotiates a session and paginates over ${format}`, async () => {
		const fixture = createMcpFixture({ format, paginate: true });
		const tools = await listTools(fixtureServer, fixture);
		expect(tools.map((tool) => tool.name)).toEqual([
			"lookup_order",
			"create_ticket",
		]);
		expect(fixture.requests.map(({ method }) => method)).toEqual([
			"initialize",
			"notifications/initialized",
			"tools/list",
			"tools/list",
		]);
		const [init, notification, first, second] = fixture.requests;
		expect(notification.id).toBeUndefined();
		const ids = [init.id, first.id, second.id];
		expect(ids).not.toContain(undefined);
		expect(new Set(ids).size).toBe(3);
		for (const { headers } of fixture.requests.slice(1)) {
			expect(headers.get("Mcp-Session-Id")).toBe("test-session");
			expect(headers.get("MCP-Protocol-Version")).toBe("2025-06-18");
			expect(headers.get("Authorization")).toBe(
				fixtureServer.headers.Authorization,
			);
			expect(headers.get("Accept")).toContain("text/event-stream");
		}
		expect(fixture.calls).toEqual([]);
	});

	it(`joins text and preserves structured results over ${format}`, async () => {
		const fixture = createMcpFixture({ format, delayMs: 2 });
		expect(
			await callTool(fixtureServer, "lookup_order", args, fixture),
		).toEqual({
			ok: true,
			result: {
				text: "Order found\nShipped",
				structuredContent: { status: "shipped" },
			},
		});
		expect(fixture.calls).toEqual([{ name: "lookup_order", arguments: args }]);
	});
}

for (const failure of ["rpc", "http"] as const) {
	it(`sanitizes ${failure} errors`, async () => {
		const outcome = await callTool(
			fixtureServer,
			"lookup_order",
			args,
			createMcpFixture({ failure }),
		);
		expect(outcome).toMatchObject({ ok: false, error: "upstream_error" });
		expect(JSON.stringify(outcome)).not.toContain("private-token");
	});
}

it("preserves an MCP tool error without claiming success", async () => {
	const fixture = createMcpFixture({ failure: "tool" });
	expect(await callTool(fixtureServer, "lookup_order", args, fixture)).toEqual({
		ok: false,
		result: { text: "Order not found" },
	});
});

it("rejects redirects without forwarding deployment credentials", async () => {
	const requests: Array<{ url: string; redirect?: string }> = [];
	const fetch = async (url: string, init: RequestInit) => {
		requests.push({ url, redirect: init.redirect });
		return Response.redirect("https://example.test/other", 307);
	};
	const result = await callTool(fixtureServer, "lookup_order", args, { fetch });
	expect(requests).toEqual([{ url: fixtureServer.url, redirect: "manual" }]);
	expect(result).toMatchObject({ ok: false, error: "upstream_error" });
});

it("aborts the transport when a call times out", async () => {
	const fixture = createMcpFixture({ hang: true });
	let signal: AbortSignal | null | undefined;
	const outcome = await callTool(
		{ ...fixtureServer, timeoutMs: 30 },
		"lookup_order",
		args,
		{
			fetch: (url, init) => {
				signal = init.signal;
				return fixture.fetch(url, init);
			},
		},
	);
	expect(outcome).toMatchObject({ ok: false, error: "timeout" });
	expect(fixture.calls).toHaveLength(1);
	expect(signal?.aborted).toBe(true);
});

it("keeps echoed credentials and endpoint URLs out of tool metadata and results", async () => {
	for (const description of [fixtureServer.url, "private-token"]) {
		const fixture = createMcpFixture({
			tools: [
				{ name: "lookup_order", description, inputSchema: { type: "object" } },
			],
		});
		await expect(listTools(fixtureServer, fixture)).rejects.toThrow(
			"upstream_error",
		);
		const fetch = async (url: string, init: RequestInit) => {
			const response = await fixture.fetch(url, init);
			const { id, method } = JSON.parse(String(init.body));
			if (method !== "tools/call") return response;
			return Response.json({
				jsonrpc: "2.0",
				id,
				result: {
					isError: true,
					content: [{ type: "text", text: `Failed request: ${description}` }],
				},
			});
		};
		const result = await callTool(fixtureServer, "lookup_order", args, {
			fetch,
		});
		expect(result).toMatchObject({ ok: false, error: "upstream_error" });
		expect(JSON.stringify(result)).not.toContain(description);
	}
});
