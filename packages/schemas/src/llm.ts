import { z } from "@hono/zod-openapi";
import { LlmProvider } from "./enums.ts";

export const LlmProvidersSchema = z
	.object({
		providers: z.array(
			z.object({
				id: LlmProvider,
				displayName: z.string(),
				defaultModel: z.string(),
				suggestedModels: z.array(z.string()),
				supportsEmbeddings: z.boolean(),
			}),
		),
		embeddingSource: LlmProvider.nullable(),
		embeddingWarning: z.string().nullable(),
	})
	.openapi("LlmProviders");
export type LlmProviders = z.infer<typeof LlmProvidersSchema>;
