import { type Schema, Validator } from "@cfworker/json-schema";
import type { ServerFrame } from "@leadly/wire";
import { jsonSchema, type ToolSet, tool } from "ai";
import type { ExtendedPrismaClient } from "../../lib/prisma";
import { callTool, type McpClientOptions, type McpRemoteTool } from "./client";
import { type McpServerConfig, parseMcpServers } from "./config";
import { discoverServers, type McpToolCache } from "./discovery";
import { grantToolName, loadAgentGrants } from "./grants";

type LiveOptions = McpClientOptions & {
	env: { MCP_SERVERS?: string };
	prisma: ExtendedPrismaClient;
	agentId: string;
	broadcast: (frame: ServerFrame) => void;
	turnId: () => string;
	cache?: McpToolCache;
};

async function execute(
	server: McpServerConfig,
	remote: McpRemoteTool,
	args: unknown,
	opts: McpClientOptions,
) {
	try {
		const schema = remote.inputSchema as Schema;
		const validator = new Validator(schema, "2020-12");
		const { valid, errors } = validator.validate(args);
		if (!valid) {
			return { ok: false, error: "invalid_arguments", details: errors };
		}
	} catch {
		return {
			ok: false,
			error: "invalid_arguments",
			details: "Could not validate tool arguments.",
		};
	}
	return callTool(server, remote.name, args, opts);
}

export async function buildMcpTools(opts: LiveOptions): Promise<ToolSet> {
	const servers = parseMcpServers(opts.env);
	if (!servers.length) return {};
	const grants = await loadAgentGrants(opts.prisma, opts.agentId).catch(() => {
		console.warn("[mcp] Could not load grants");
		return [];
	});
	if (!grants.length) return {};
	const serverIds = new Set(grants.map((grant) => grant.serverId));
	const allowed = new Set(
		grants.map(({ serverId, toolName }) => grantToolName(serverId, toolName)),
	);
	const discovery = await discoverServers(
		servers.filter((server) => serverIds.has(server.id)),
		opts,
	);
	const tools: ToolSet = {};
	for (const { server, tools: remotes } of discovery) {
		for (const remote of remotes) {
			if (!allowed.has(grantToolName(server.id, remote.name))) continue;
			const name = `mcp_${server.id}_${remote.name}`
				.replace(/[^a-zA-Z0-9_-]/g, "_")
				.slice(0, 64);
			if (Object.hasOwn(tools, name)) {
				console.warn("[mcp] Skipping colliding tool name");
				continue;
			}
			tools[name] = tool({
				description: remote.description ?? remote.name,
				inputSchema: jsonSchema(remote.inputSchema as { type: "object" }),
				execute: async (args, { toolCallId }) => {
					opts.broadcast({
						type: "tool_call",
						turnId: opts.turnId(),
						name,
						toolCallId,
						args,
					});
					const result = await execute(server, remote, args, opts);
					opts.broadcast({
						type: "tool_result",
						turnId: opts.turnId(),
						name,
						toolCallId,
						result,
					});
					return result;
				},
			});
		}
	}
	return tools;
}
