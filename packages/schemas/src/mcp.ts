import { z } from "@hono/zod-openapi";

export const McpServerId = z
	.string()
	.regex(/^[a-z0-9][a-z0-9_-]{0,23}$/)
	.openapi("McpServerId");
export type McpServerId = z.infer<typeof McpServerId>;

export const McpToolSchema = z
	.object({
		name: z.string(),
		description: z.string().nullable(),
		inputSchema: z.unknown(),
		granted: z.boolean(),
	})
	.openapi("McpTool");
export type McpTool = z.infer<typeof McpToolSchema>;

export const McpServerSchema = z
	.object({
		id: McpServerId,
		name: z.string(),
		status: z.enum(["ok", "error"]),
		error: z.string().nullable(),
		tools: z.array(McpToolSchema),
	})
	.openapi("McpServer");
export type McpServer = z.infer<typeof McpServerSchema>;

export const McpToolGrantSchema = z
	.object({
		serverId: McpServerId,
		toolName: z.string().min(1).max(128),
	})
	.openapi("McpToolGrant");
export type McpToolGrant = z.infer<typeof McpToolGrantSchema>;

export const AgentMcpAccessSchema = z
	.object({
		configured: z.boolean(),
		canEdit: z.boolean(),
		servers: z.array(McpServerSchema),
		staleGrants: z.array(McpToolGrantSchema),
	})
	.openapi("AgentMcpAccess");
export type AgentMcpAccess = z.infer<typeof AgentMcpAccessSchema>;

export const UpdateAgentMcpGrantsSchema = z
	.object({
		grants: z.array(McpToolGrantSchema).max(200),
	})
	.openapi("UpdateAgentMcpGrants");
export type UpdateAgentMcpGrants = z.infer<typeof UpdateAgentMcpGrantsSchema>;
