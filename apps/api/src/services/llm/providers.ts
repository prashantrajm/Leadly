import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { LlmProvider } from "@leadly/schemas";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { defaultSettingsMiddleware, wrapLanguageModel } from "ai";

export const openRouter = {
	id: LlmProvider.enum.openrouter,
	displayName: "OpenRouter",
	envKey: "OPENROUTER_API_KEY",
	defaultModel: "tencent/hy3-preview:free",
	suggestedModels: ["tencent/hy3-preview:free", "openai/gpt-4o-mini"],
	supportsEmbeddings: true,
	embeddings: { model: "openai/text-embedding-3-small", dimensions: 1536 },
	create(apiKey: string) {
		const provider = createOpenRouter({ apiKey });
		return { ...provider, embeddingModel: provider.textEmbeddingModel };
	},
} as const;

export const openAI = {
	id: LlmProvider.enum.openai,
	displayName: "OpenAI",
	envKey: "OPENAI_API_KEY",
	defaultModel: "gpt-4.1-mini",
	suggestedModels: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini"],
	supportsEmbeddings: true,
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

export const anthropic = {
	id: LlmProvider.enum.anthropic,
	displayName: "Anthropic",
	envKey: "ANTHROPIC_API_KEY",
	defaultModel: "claude-haiku-4-5",
	suggestedModels: ["claude-haiku-4-5", "claude-sonnet-4-6"],
	supportsEmbeddings: false,
	embeddings: null,
	create(apiKey: string) {
		return createAnthropic({ apiKey });
	},
} as const;

export const providers = [openRouter, openAI, anthropic] as const;
export type ProviderEnv = Partial<
	Record<(typeof providers)[number]["envKey"], string>
>;

export function configuredProviders(env: ProviderEnv) {
	return providers.filter((provider) => env[provider.envKey]?.trim());
}

export function embeddingWarning(env: ProviderEnv): string | null {
	if (!env.ANTHROPIC_API_KEY?.trim()) return null;
	if (providers.some((p) => p.supportsEmbeddings && env[p.envKey]?.trim()))
		return null;
	return "Anthropic does not support embeddings. KB retrieval and re-embedding are unavailable until an embedding provider is configured.";
}
