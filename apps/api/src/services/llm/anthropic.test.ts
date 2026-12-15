import { expect, spyOn, test } from "bun:test";
import { makeEmbeddingsClient } from "../../lib/embeddings";
import { generateObject } from "../../lib/langsmith";
import { runTurn } from "../agent-loop";
import { buildAnalysisRequest } from "../conversation-analysis";
import { ReplyStream } from "../natural-messaging/reply-stream";
import { requestHandoffSpec } from "../system-tools";
import { anthropic, embeddingWarning } from "./providers";
import {
	createRegistry,
	getEmbeddingSource,
	resolveChatModel,
} from "./registry";

const env = { ANTHROPIC_API_KEY: "test-only", OPENROUTER_API_KEY: "test-only" };
const id = `anthropic:${anthropic.defaultModel}` as const;

test("Claude requires a key and cannot supply embeddings", () => {
	for (const key of [undefined, "", "  "]) {
		const registry = createRegistry({ ...env, ANTHROPIC_API_KEY: key });
		expect(() => registry.languageModel(id)).toThrow("No such provider");
	}
	expect(createRegistry(env).languageModel(id).modelId).toBe(
		anthropic.defaultModel,
	);
	expect(() =>
		createRegistry(env).embeddingModel("anthropic:example"),
	).toThrow();
	expect(embeddingWarning(env)).toBeNull();
	expect(embeddingWarning({})).toBeNull();
	const onlyClaude = { ...env, OPENROUTER_API_KEY: " " };
	expect(getEmbeddingSource(onlyClaude)).toBeNull();
	expect(() => makeEmbeddingsClient(onlyClaude)).toThrow(
		"No embedding provider",
	);
	const withOpenAI = { ...onlyClaude, OPENAI_API_KEY: "test-only" };
	expect(embeddingWarning(withOpenAI)).toBeNull();
	expect(getEmbeddingSource(withOpenAI)).toBe("openai");
	expect(getEmbeddingSource(env)).toBe("openrouter");
	const warning = embeddingWarning(onlyClaude);
	expect(warning).toContain("KB retrieval and re-embedding");
});

const message = {
	type: "message",
	id: "msg_1",
	role: "assistant",
	model: anthropic.defaultModel,
	usage: { input_tokens: 12, output_tokens: 5 },
};

function stream(text: string, handoff = false) {
	const events = [
		{ type: "message_start", message: { ...message, content: [] } },
		{
			type: "content_block_start",
			index: 0,
			content_block: { type: "text", text: "" },
		},
		{
			type: "content_block_delta",
			index: 0,
			delta: { type: "text_delta", text },
		},
		{ type: "content_block_stop", index: 0 },
		...(handoff
			? [
					{
						type: "content_block_start",
						index: 1,
						content_block: {
							type: "tool_use",
							id: "toolu_1",
							name: "request_handoff",
							input: {},
						},
					},
					{
						type: "content_block_delta",
						index: 1,
						delta: {
							type: "input_json_delta",
							partial_json: '{"reason":"Requested a human"}',
						},
					},
					{ type: "content_block_stop", index: 1 },
				]
			: []),
		{
			type: "message_delta",
			delta: { stop_reason: handoff ? "tool_use" : "end_turn" },
			usage: { output_tokens: 5 },
		},
		{ type: "message_stop" },
	];
	return new Response(
		events
			.map(
				(event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
			)
			.join(""),
		{
			headers: { "Content-Type": "text/event-stream" },
		},
	);
}

test("Anthropic streams across a tool step using a top-level system prompt", async () => {
	const fetch = spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(stream("Checking.", true))
		.mockResolvedValueOnce(stream("Connected."));
	try {
		let n = 0;
		const reply = new ReplyStream({
			natural: true,
			newId: () => String(++n),
			emit: () => {},
		});
		const deltas: string[] = [];
		const result = await runTurn({
			model: resolveChatModel(env, anthropic.defaultModel, anthropic.id).model,
			system: "Help visitors.",
			history: [],
			userMessage: "Get a human.",
			tools: {
				request_handoff: {
					...requestHandoffSpec,
					execute: async () => ({ ok: true }),
				},
			},
			onToken(delta) {
				deltas.push(delta);
				reply.push(delta);
			},
		});
		expect(deltas).toEqual(["Checking.", "\n\nConnected."]);
		expect(result.finishReason).toBe("stop");
		expect(reply.finish(result.finishReason).map((b) => b.text)).toEqual([
			"Checking.",
			"Connected.",
		]);
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toMatchObject({
			system: [{ type: "text", text: "Help visitors." }],
			messages: [
				{ role: "user" },
				{
					role: "assistant",
					content: [
						{ type: "text" },
						{ type: "tool_use", id: "toolu_1", name: "request_handoff" },
					],
				},
				{
					role: "user",
					content: [
						{
							type: "tool_result",
							tool_use_id: "toolu_1",
							content: '{"ok":true}',
						},
					],
				},
			],
		});
	} finally {
		fetch.mockRestore();
	}
});

test("Claude generates a structured conversation summary", async () => {
	const summary = {
		summary: "Visitor asked for a human.",
		sentiment: "neutral" as const,
	};
	const fetch = spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json({
			...message,
			stop_reason: "end_turn",
			content: [{ type: "text", text: JSON.stringify(summary) }],
		}),
	);
	try {
		const { object } = await generateObject({
			model: resolveChatModel(env, anthropic.defaultModel, anthropic.id).model,
			...buildAnalysisRequest([{ role: "user", text: "Get a human." }], {
				fields: [],
				keyFacts: false,
			}),
		});
		expect(object).toEqual(summary);
		expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
			output_config: { format: { type: "json_schema" } },
		});
	} finally {
		fetch.mockRestore();
	}
});
