import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { generateObject, streamText } from "ai";
import { makeEmbeddingsClient } from "../../lib/embeddings";
import { buildAnalysisRequest } from "../conversation-analysis";
import {
	captureContactSpec,
	endConversationSpec,
	requestHandoffSpec,
} from "../system-tools";
import { openAI } from "./providers";
import {
	createRegistry,
	getEmbeddingSource,
	resolveChatModel,
} from "./registry";

const env = { OPENAI_API_KEY: "test-only" };
const { model } = resolveChatModel(env, openAI.defaultModel, openAI.id);
const http: { fetch: (...args: Parameters<typeof fetch>) => Promise<Response> } =
	globalThis;

afterEach(() => mock.restore());

test("OpenAI requires a nonblank key and backs embeddings only without OpenRouter", () => {
	for (const key of [undefined, "", " "]) {
		const blank = { OPENAI_API_KEY: key };
		expect(getEmbeddingSource(blank)).toBeNull();
		expect(() => createRegistry(blank)).toThrow("No LLM provider configured");
		const registry = createRegistry({ ...blank, OPENROUTER_API_KEY: "router" });
		expect(() => registry.languageModel("openai:test")).toThrow(
			"No such provider",
		);
		expect(() => makeEmbeddingsClient(blank)).toThrow("No embedding provider");
	}
	expect(getEmbeddingSource({ ...env, OPENROUTER_API_KEY: " " })).toBe(
		"openai",
	);
	expect(getEmbeddingSource({ ...env, OPENROUTER_API_KEY: "router" })).toBe(
		"openrouter",
	);
});

test("direct embeddings use text-embedding-3-small and enforce 1536 dimensions", async () => {
	const vector = Array(1536).fill(0);
	spyOn(http, "fetch").mockImplementation(async (url, init) => {
		expect(String(url)).toBe("https://api.openai.com/v1/embeddings");
		expect(JSON.parse(String(init?.body)).model).toBe("text-embedding-3-small");
		return Response.json({ data: [{ embedding: vector }] });
	});
	const client = makeEmbeddingsClient(env);
	expect(await client.embedOne("hello")).toHaveLength(1536);
	vector.pop();
	await expect(client.embedBatch(["hello"])).rejects.toThrow(
		"dimension mismatch",
	);
});

test("OpenAI accepts optional fields in the structured summary schema", async () => {
	const summary = { summary: "Visitor asked about pricing." };
	spyOn(http, "fetch").mockImplementation(async (_, init) => {
		const body = JSON.parse(String(init?.body));
		expect(body.response_format.json_schema.strict).toBe(false);
		return Response.json({
			choices: [
				{
					index: 0,
					message: { role: "assistant", content: JSON.stringify(summary) },
					finish_reason: "stop",
				},
			],
		});
	});
	const request = buildAnalysisRequest([{ role: "user", text: "How much?" }], {
		fields: [],
		keyFacts: false,
	});
	expect((await generateObject({ model, ...request })).object).toEqual(summary);
});

test("OpenAI streams text and parses Leadly tool calls", async () => {
	const tools = {
		capture_contact: captureContactSpec,
		request_handoff: requestHandoffSpec,
		end_conversation: endConversationSpec,
	};
	const inputs = [
		{ email: "visitor@example.com" },
		{ reason: "Help", urgency: "normal" },
		{ resolution: "handed_off" },
	];
	const tool_calls = Object.keys(tools).map((name, index) => ({
		index,
		id: `call_${index}`,
		type: "function",
		function: { name, arguments: JSON.stringify(inputs[index]) },
	}));
	spyOn(http, "fetch").mockImplementation(async (_, init) => {
		const body = JSON.parse(String(init?.body));
		expect(body.model).toBe(openAI.defaultModel);
		expect(body.tools).toHaveLength(3);
		const chunks = [
			{ delta: { role: "assistant", content: "Hello" }, finish_reason: null },
			{ delta: { tool_calls }, finish_reason: "tool_calls" },
		];
		return new Response(
			`${chunks
				.map(
					(choice) =>
						`data: ${JSON.stringify({ choices: [{ index: 0, ...choice }] })}\n\n`,
				)
				.join("")}data: [DONE]\n\n`,
			{ headers: { "Content-Type": "text/event-stream" } },
		);
	});
	const result = streamText({ model, tools, prompt: "Hello" });
	expect(await result.text).toBe("Hello");
	expect(await result.finishReason).toBe("tool-calls");
	expect((await result.toolCalls).map((call) => call.input)).toEqual(inputs);
});
