import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { ErrorSchema, LlmProvidersSchema } from "@leadly/schemas";
import {
	configuredProviders,
	embeddingWarning,
} from "../services/llm/providers";
import { getEmbeddingSource } from "../services/llm/registry";
import type { AppEnv } from "../types";

export const llmApp = new OpenAPIHono<AppEnv>();

const listProviders = createRoute({
	method: "get",
	path: "/providers",
	tags: ["LLM"],
	responses: {
		200: {
			description: "Configured providers and embedding availability",
			content: { "application/json": { schema: LlmProvidersSchema } },
		},
		401: {
			description: "Unauthorized",
			content: { "application/json": { schema: ErrorSchema } },
		},
	},
});

llmApp.openapi(listProviders, (c) => {
	return c.json(
		LlmProvidersSchema.parse({
			providers: configuredProviders(c.env),
			embeddingSource: getEmbeddingSource(c.env),
			embeddingWarning: embeddingWarning(c.env),
		}),
		200,
	);
});
