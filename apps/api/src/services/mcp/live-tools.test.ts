import { expect, it, mock, spyOn } from "bun:test";
import type { ServerFrame } from "@leadly/wire";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import type { ExtendedPrismaClient } from "../../lib/prisma";
import { runTurn } from "../agent-loop";
import { buildMcpTools } from "./live-tools";
import { createMcpFixture, fixtureServer } from "./test-fixture";

const name = "mcp_orders_lookup_order";
const args = { orderId: "123" };
const options = { toolCallId: "call-1", messages: [] };

function setup(fixture = createMcpFixture(), grants = ["lookup_order"]) {
	const findMany = mock(async ({ where }: { where: { agentId: string } }) =>
		where.agentId === "a"
			? grants.map((tool) => ({ name: `mcp:orders:${tool}` }))
			: [],
	);
	const frames: ServerFrame[] = [];
	const opts = {
		env: {
			MCP_SERVERS: JSON.stringify([
				fixtureServer,
				{ ...fixtureServer, id: "other" },
			]),
		},
		prisma: { tool: { findMany } } as unknown as ExtendedPrismaClient,
		agentId: "a",
		fetch: fixture.fetch,
		broadcast: (frame: ServerFrame) => frames.push(frame),
		turnId: () => "turn-1",
		cache: new Map(),
	};
	return { opts, fixture, frames, findMany };
}

it("grants only the exact live tool, calls it once, and broadcasts both frames", async () => {
	const { opts, fixture, frames } = setup(createMcpFixture(), [
		"lookup_order",
		"stale",
	]);
	const tools = await buildMcpTools(opts);
	expect(Object.keys(tools)).toEqual([name]);
	expect(tools.mcp_orders_create_ticket).toBeUndefined();
	expect(fixture.requests).toHaveLength(3);
	const result = await tools[name].execute?.(args, options);
	expect(result).toMatchObject({ ok: true });
	expect(fixture.calls).toEqual([{ name: "lookup_order", arguments: args }]);
	expect(frames).toEqual([
		{ type: "tool_call", turnId: "turn-1", toolCallId: "call-1", name, args },
		{
			type: "tool_result",
			turnId: "turn-1",
			toolCallId: "call-1",
			name,
			result,
		},
	]);
	expect(JSON.stringify([tools, frames])).not.toMatch(
		/private-token|example\.test/,
	);
});

it("makes no request for agent B and never reuses cached grants", async () => {
	const { opts, fixture } = setup();
	await buildMcpTools(opts);
	fixture.requests.length = 0;
	expect(await buildMcpTools({ ...opts, agentId: "b" })).toEqual({});
	expect(fixture.requests).toEqual([]);
	expect(fixture.calls).toEqual([]);
});

it("does no DB or fetch work without configured servers", async () => {
	const { opts, fixture, findMany } = setup();
	expect(await buildMcpTools({ ...opts, env: {} })).toEqual({});
	expect(findMany).not.toHaveBeenCalled();
	expect(fixture.requests).toEqual([]);
});

it("rejects missing, mistyped and extra arguments before making a call", async () => {
	const { opts, fixture } = setup();
	const tools = await buildMcpTools(opts);
	for (const invalid of [{}, { orderId: 123 }, { ...args, extra: true }]) {
		const result = await tools[name].execute?.(invalid, options);
		expect(result).toMatchObject({
			ok: false,
			error: "invalid_arguments",
			details: expect.any(Array),
		});
	}
	expect(fixture.requests).toHaveLength(3);
	expect(fixture.calls).toEqual([]);
});

it("keeps the first grant when normalized and truncated tool names collide", async () => {
	const names = [
		"lookup.order",
		"lookup_order",
		"x".repeat(64),
		"x".repeat(65),
	];
	const fixture = createMcpFixture({
		tools: names.map((name) => ({
			name,
			description: null,
			inputSchema: { type: "object" },
		})),
	});
	const { opts } = setup(fixture, names);
	const warn = spyOn(console, "warn").mockImplementation(() => {});
	try {
		const tools = await buildMcpTools(opts);
		expect(Object.keys(tools)).toEqual([name, `mcp_orders_${"x".repeat(53)}`]);
		await tools[name].execute?.(args, options);
		expect(fixture.calls[0].name).toBe("lookup.order");
		expect(warn).toHaveBeenCalledTimes(2);
	} finally {
		warn.mockRestore();
	}
});

it("returns a timeout to the model and lets the chat continue", async () => {
	const { opts, frames, fixture } = setup(createMcpFixture({ hang: true }));
	const tools = await buildMcpTools(opts);
	const usage = {
		inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
		outputTokens: { total: 5, text: 5, reasoning: 0 },
	};
	let step = 0;
	const model = new MockLanguageModelV3({
		doStream: async () => ({
			stream:
				step++ === 0
					? simulateReadableStream({
							chunks: [
								{
									type: "tool-call",
									toolCallId: "call-1",
									toolName: name,
									input: JSON.stringify(args),
								},
								{
									type: "finish",
									finishReason: { unified: "tool-calls", raw: "tool_calls" },
									usage,
								},
							],
						})
					: simulateReadableStream({
							chunks: [
								{ type: "text-start", id: "1" },
								{
									type: "text-delta",
									id: "1",
									delta: "I couldn't confirm the order.",
								},
								{ type: "text-end", id: "1" },
								{
									type: "finish",
									finishReason: { unified: "stop", raw: "stop" },
									usage,
								},
							],
						}),
		}),
	});
	const result = await runTurn({
		model,
		tools,
		history: [],
		userMessage: "Order 123?",
		system: "Support",
	});
	expect(fixture.calls).toHaveLength(1);
	expect(frames[1]).toMatchObject({
		type: "tool_result",
		result: { ok: false, error: "timeout" },
	});
	expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain("timeout");
	expect(result.text).toBe("I couldn't confirm the order.");
});
