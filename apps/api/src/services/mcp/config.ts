import { McpServerId } from "@leadly/schemas";
import { z } from "zod";

const ServerConfig = z.object({
	id: McpServerId,
	name: z.string().trim().min(1),
	url: z.url({ protocol: /^https?$/ }).pipe(
		z.string().refine((value) => {
			const url = new URL(value);
			return !url.username && !url.password;
		}),
	),
	headers: z
		.record(z.string(), z.string().regex(/^[^\r\n]*$/))
		.refine((headers) => {
			try {
				new Headers(headers);
				return true;
			} catch {
				return false;
			}
		})
		.optional(),
	timeoutMs: z
		.number()
		.default(10_000)
		.transform((ms) => Math.max(1000, Math.min(30_000, Math.trunc(ms)))),
});

export type McpServerConfig = z.infer<typeof ServerConfig>;

export function parseMcpServers(env: {
	MCP_SERVERS?: string;
}): McpServerConfig[] {
	if (!env.MCP_SERVERS?.trim()) return [];
	let entries: unknown;
	try {
		entries = JSON.parse(env.MCP_SERVERS);
	} catch {
		console.warn("[mcp] Invalid server configuration JSON");
		return [];
	}
	if (!Array.isArray(entries)) {
		console.warn("[mcp] Expected an array of servers");
		return [];
	}
	const servers = new Map<string, McpServerConfig>();
	for (const entry of entries) {
		const parsed = ServerConfig.safeParse(entry);
		if (!parsed.success || servers.has(parsed.data.id)) {
			console.warn("[mcp] Skipping invalid or duplicate server");
			continue;
		}
		servers.set(parsed.data.id, parsed.data);
	}
	return [...servers.values()];
}
