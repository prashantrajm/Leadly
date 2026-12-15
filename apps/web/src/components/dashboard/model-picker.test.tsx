import type { LlmProviders } from "@leadly/schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModelPicker } from "./model-picker";

function renderPicker(defaultProvider: string) {
	const client = new QueryClient();
	client.setQueryData<LlmProviders>(["llm", "providers"], {
		providers: [
			{
				id: "openai",
				displayName: "OpenAI",
				defaultModel: "gpt-4.1-mini",
				suggestedModels: ["gpt-4.1-mini", "gpt-4.1"],
				supportsEmbeddings: true,
			},
		],
		embeddingSource: "openai",
		embeddingWarning: null,
	});
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<ModelPicker
				defaultProvider={defaultProvider}
				defaultModel="my-custom-model"
				onChange={() => {}}
			/>
		</QueryClientProvider>,
	);
}

describe("ModelPicker", () => {
	it("keeps a custom model alongside the provider's suggestions", () => {
		const html = renderPicker("openai");
		expect(html).toContain('value="my-custom-model"');
		expect(html).toContain("gpt-4.1-mini");
		expect(html).toContain("gpt-4.1</button>");
	});

	it("does not silently switch away from a removed provider", () => {
		const html = renderPicker("anthropic");
		expect(html).toContain("anthropic is no longer configured");
		expect(html).not.toContain("gpt-4.1-mini");
	});

	it("shows an out-of-catalog ID as unavailable", () => {
		const html = renderPicker("retired");
		expect(html).toContain("retired is no longer configured");
		expect(html).toContain("Choose a configured provider");
	});
});
