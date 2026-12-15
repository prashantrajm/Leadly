import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { defaultSettingsMiddleware, wrapLanguageModel } from "ai";

export const openRouter = {
	id: "openrouter",
	displayName: "OpenRouter",
	envKey: "OPENROUTER_API_KEY",
	defaultModel: "tencent/hy3-preview:free",
	suggestedModels: ["tencent/hy3-preview:free", "openai/gpt-4o-mini"],
	embeddings: { model: "openai/text-embedding-3-small", dimensions: 1536 },
	create(apiKey: string) {
		const provider = createOpenRouter({ apiKey });
		return { ...provider, embeddingModel: provider.textEmbeddingModel };
	},
} as const;

export const openAI = {
	id: "openai",
	displayName: "OpenAI",
	envKey: "OPENAI_API_KEY",
	defaultModel: "gpt-4.1-mini",
	suggestedModels: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini"],
	embeddings: { model: "text-embedding-3-small", dimensions: 1536 },
	create(apiKey: string) {
		const provider = createOpenAI({ apiKey });
		return {
			...provider,
			languageModel: (modelId: string) =>
				wrapLanguageModel({
					model: provider.chat(modelId),
					middleware: defaultSettingsMiddleware({
						settings: {
							providerOptions: { openai: { strictJsonSchema: false } },
						},
					}),
				}),
		};
	},
} as const;

export const providers = [openRouter, openAI] as const;
export type ProviderEnv = Partial<
	Record<(typeof providers)[number]["envKey"], string>
>;
