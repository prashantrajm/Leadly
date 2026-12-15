import { expect, test } from "bun:test";
import { openRouter, providers } from "./providers";
import { createRegistry, resolveChatModel } from "./registry";

const env = { OPENROUTER_API_KEY: "test-only" };

test("catalog ids are unique and defaults are suggested", () => {
	expect(new Set(providers.map((p) => p.id)).size).toBe(providers.length);
	for (const provider of providers) {
		expect(provider.suggestedModels).toContain(provider.defaultModel);
	}
});

test("chat preserves the OpenRouter slug and reports the selected provider", () => {
	const { model, provider } = resolveChatModel(env, "tencent/hy3-preview:free");
	expect(provider).toBe("openrouter");
	expect(model.provider).toBe(provider);
	expect(model.modelId).toBe("tencent/hy3-preview:free");
});

test("the registry exposes the existing 1536-dimensional embedding model", () => {
	const { id, embeddings } = openRouter;
	const model = createRegistry(env).embeddingModel(`${id}:${embeddings.model}`);
	expect(model.modelId).toBe("openai/text-embedding-3-small");
	expect(embeddings.dimensions).toBe(1536);
});

test("missing or blank secrets never register a provider", () => {
	for (const key of [undefined, "", "  "]) {
		const registry = createRegistry({ OPENROUTER_API_KEY: key });
		expect(() => registry.languageModel("openrouter:example")).toThrow(
			"No such provider",
		);
		expect(() => registry.embeddingModel("openrouter:example")).toThrow(
			"No such provider",
		);
	}
});
