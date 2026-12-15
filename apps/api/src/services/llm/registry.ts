import { createProviderRegistry } from "ai";
import {
	embeddingWarning,
	openAI,
	openRouter,
	type ProviderEnv,
	providers,
} from "./providers";

export function getEmbeddingSource(env: ProviderEnv) {
	if (env[openRouter.envKey]?.trim()) return openRouter.id;
	if (env[openAI.envKey]?.trim()) return openAI.id;
	return null;
}

let warnedAboutEmbeddings = false;

export function createRegistry(env: ProviderEnv) {
	if (!warnedAboutEmbeddings) {
		const warning = embeddingWarning(env);
		if (warning) {
			console.warn(warning);
			warnedAboutEmbeddings = true;
		}
	}
	const configured = providers.flatMap((provider) => {
		const key = env[provider.envKey]?.trim();
		return key ? [[provider.id, provider.create(key)] as const] : [];
	});
	if (configured.length === 0) {
		const keys = providers.map((provider) => provider.envKey).join(", ");
		throw new Error(
			`No LLM provider configured. Set at least one deployment secret: ${keys}.`,
		);
	}
	return createProviderRegistry(Object.fromEntries(configured));
}

export function resolveChatModel(
	env: ProviderEnv,
	modelId: string,
	provider: (typeof providers)[number]["id"] = openRouter.id,
) {
	const model = createRegistry(env).languageModel(`${provider}:${modelId}`);
	return { provider, model };
}
