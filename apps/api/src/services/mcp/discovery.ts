import { listTools, type McpClientOptions, type McpRemoteTool } from "./client";
import type { McpServerConfig } from "./config";

export type McpDiscovery = {
	server: McpServerConfig;
	tools: McpRemoteTool[];
	error: string | null;
};

export type McpToolCache = Map<
	string,
	{ tools: McpRemoteTool[]; expiresAt: number }
>;

export function discoverServers(
	servers: McpServerConfig[],
	opts: McpClientOptions & { cache?: McpToolCache } = {},
): Promise<McpDiscovery[]> {
	return Promise.all(
		servers.map(async (server) => {
			const cached = opts.cache?.get(server.id);
			if (cached && cached.expiresAt > Date.now()) {
				return { server, tools: cached.tools, error: null };
			}
			try {
				const tools = await listTools(server, opts);
				opts.cache?.set(server.id, { tools, expiresAt: Date.now() + 60_000 });
				return { server, tools, error: null };
			} catch (error) {
				return {
					server,
					tools: [],
					error:
						error instanceof Error && error.message === "timeout"
							? "timeout"
							: "upstream_error",
				};
			}
		}),
	);
}
