import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
	type AgentMcpAccess,
	AgentMcpAccessSchema,
	ErrorSchema,
	type McpToolGrant,
	UpdateAgentMcpGrantsSchema,
} from "@leadly/schemas";
import type { MiddlewareHandler } from "hono";
import { getPrisma } from "../lib/prisma";
import { type ResolvedMembership, requireAgentAccess } from "../middleware/org";
import {
	discoverServers,
	grantToolName,
	loadAgentGrants,
	type McpDiscovery,
	type McpRemoteTool,
	parseMcpServers,
	replaceAgentGrants,
} from "../services/mcp";
import type { AppEnv } from "../types";

export const mcpApp = new OpenAPIHono<AppEnv>();

const params = z.object({ agentId: z.string() });
const responses = {
	200: {
		content: { "application/json": { schema: AgentMcpAccessSchema } },
		description: "Discovered MCP tools and the agent's grants",
	},
	401: {
		content: { "application/json": { schema: ErrorSchema } },
		description: "Unauthorized",
	},
	403: {
		content: { "application/json": { schema: ErrorSchema } },
		description: "Forbidden",
	},
	404: {
		content: { "application/json": { schema: ErrorSchema } },
		description: "Agent not found",
	},
};

const getAccessRoute = createRoute({
	method: "get",
	path: "/",
	tags: ["MCP"],
	request: { params },
	middleware: [requireAgentAccess] as const,
	responses,
});

mcpApp.openapi(getAccessRoute, async (c) => {
	const { agentId } = c.req.valid("param");
	const prisma = getPrisma(c.env.DATABASE_URL);
	const [discovery, grants] = await Promise.all([
		discoverServers(parseMcpServers(c.env)),
		loadAgentGrants(prisma, agentId),
	]);
	return c.json(mcpAccess(discovery, grants, c.get("membership").role), 200);
});

const requireGrantEditor: MiddlewareHandler<AppEnv> = async (c, next) => {
	if (!canEditGrants(c.get("membership").role)) {
		return c.json(
			{ error: "Forbidden", message: "Org admin or owner required" },
			403,
		);
	}
	return next();
};

const updateGrantsRoute = createRoute({
	method: "put",
	path: "/grants",
	tags: ["MCP"],
	request: {
		params,
		body: {
			required: true,
			content: { "application/json": { schema: UpdateAgentMcpGrantsSchema } },
		},
	},
	middleware: [requireAgentAccess, requireGrantEditor] as const,
	responses: {
		...responses,
		400: {
			content: { "application/json": { schema: ErrorSchema } },
			description: "Invalid MCP grants",
		},
	},
});

mcpApp.openapi(updateGrantsRoute, async (c) => {
	const { role } = c.get("membership");
	const { agentId } = c.req.valid("param");
	const { organizationId } = c.get("agent");
	const { grants } = c.req.valid("json");
	const prisma = getPrisma(c.env.DATABASE_URL);
	const [discovery, stored] = await Promise.all([
		discoverServers(parseMcpServers(c.env)),
		prisma.tool.findMany({
			where: {
				organizationId,
				agentId,
				scope: "customer",
				enabled: true,
				name: { in: grants.map(grantKey) },
			},
			select: { name: true, description: true, inputSchema: true },
		}),
	]);
	const result = resolveGrants(discovery, stored, grants);
	if ("error" in result) return c.json(result, 400);

	await replaceAgentGrants(prisma, {
		organizationId,
		agentId,
		grants: result.grants,
	});
	return c.json(mcpAccess(discovery, result.grants, role), 200);
});

type GrantSnapshot = McpToolGrant &
	Pick<McpRemoteTool, "description" | "inputSchema">;

function canEditGrants(role: ResolvedMembership["role"]) {
	return role === "owner" || role === "admin";
}

function grantKey({ serverId, toolName }: McpToolGrant) {
	return grantToolName(serverId, toolName);
}

export function mcpAccess(
	discovery: McpDiscovery[],
	grants: McpToolGrant[],
	role: ResolvedMembership["role"],
): AgentMcpAccess {
	const granted = new Set(grants.map(grantKey));
	const live = new Set<string>();
	const servers: AgentMcpAccess["servers"] = discovery.map(
		({ server, tools, error }) => ({
			id: server.id,
			name: server.name,
			status: error === null ? "ok" : "error",
			error,
			tools: tools.map(({ name, description, inputSchema }) => {
				const key = grantToolName(server.id, name);
				live.add(key);
				return { name, description, inputSchema, granted: granted.has(key) };
			}),
		}),
	);
	return {
		configured: servers.length > 0,
		canEdit: canEditGrants(role),
		servers,
		staleGrants: grants
			.filter((grant) => !live.has(grantKey(grant)))
			.map(({ serverId, toolName }) => ({ serverId, toolName })),
	};
}

export function resolveGrants(
	discovery: McpDiscovery[],
	stored: McpRemoteTool[],
	requested: McpToolGrant[],
): { grants: GrantSnapshot[] } | { error: string } {
	const snapshots = new Map(stored.map((row) => [row.name, row]));
	for (const { server, tools } of discovery) {
		for (const tool of tools) {
			snapshots.set(grantToolName(server.id, tool.name), tool);
		}
	}

	const grants = new Map<string, GrantSnapshot>();
	for (const grant of requested) {
		const key = grantKey(grant);
		const snapshot = snapshots.get(key);
		if (!snapshot) {
			return {
				error: `Unknown MCP tool "${grant.toolName}" on server "${grant.serverId}".`,
			};
		}
		grants.set(key, {
			...grant,
			description: snapshot.description,
			inputSchema: snapshot.inputSchema,
		});
	}
	return { grants: [...grants.values()] };
}
