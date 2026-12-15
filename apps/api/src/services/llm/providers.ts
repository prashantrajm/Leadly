import { createOpenRouter } from "@openrouter/ai-sdk-provider";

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

export const providers = [openRouter] as const;
export type ProviderEnv = Partial<
	Record<(typeof providers)[number]["envKey"], string>
>;
