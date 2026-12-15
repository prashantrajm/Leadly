import { createProviderRegistry } from "ai";
import { openRouter, type ProviderEnv, providers } from "./providers";

export function createRegistry(env: ProviderEnv) {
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

export function resolveChatModel(env: ProviderEnv, modelId: string) {
	const provider = openRouter.id;
	const model = createRegistry(env).languageModel(`${provider}:${modelId}`);
	return { provider, model };
}
