import { createProviderRegistry } from "ai";
import { openRouter, type ProviderEnv, providers } from "./providers";

export function createRegistry(env: ProviderEnv) {
	const configured = providers.flatMap((provider) => {
		const key = env[provider.envKey]?.trim();
		return key ? [[provider.id, provider.create(key)] as const] : [];
	});
	return createProviderRegistry(Object.fromEntries(configured));
}

export function resolveChatModel(env: ProviderEnv, modelId: string) {
	const provider = openRouter.id;
	const model = createRegistry(env).languageModel(`${provider}:${modelId}`);
	return { provider, model };
}
