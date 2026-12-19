import { type McpToolGrant, McpToolGrantSchema } from "@leadly/schemas";
import type { Prisma } from "../../generated/client";
import type { ExtendedPrismaClient } from "../../lib/prisma";

export const GRANT_PREFIX = "mcp:";

export function grantToolName(serverId: string, toolName: string): string {
	return `${GRANT_PREFIX}${serverId}:${toolName}`;
}

export function parseGrantToolName(name: string): McpToolGrant | null {
	if (!name.startsWith(GRANT_PREFIX)) return null;
	const separator = name.indexOf(":", GRANT_PREFIX.length);
	if (separator < 0) return null;
	const parsed = McpToolGrantSchema.safeParse({
		serverId: name.slice(GRANT_PREFIX.length, separator),
		toolName: name.slice(separator + 1),
	});
	return parsed.success ? parsed.data : null;
}

export async function loadAgentGrants(
	prisma: ExtendedPrismaClient,
	agentId: string,
): Promise<McpToolGrant[]> {
	const rows = await prisma.tool.findMany({
		where: {
			agentId,
			scope: "customer",
			enabled: true,
			name: { startsWith: GRANT_PREFIX },
		},
		select: { name: true },
	});
	return rows
		.map(({ name }) => parseGrantToolName(name))
		.filter((grant) => grant !== null);
}

export async function replaceAgentGrants(
	prisma: ExtendedPrismaClient,
	{
		organizationId,
		agentId,
		grants,
	}: {
		organizationId: string;
		agentId: string;
		grants: Array<
			McpToolGrant & { description: string | null; inputSchema: unknown }
		>;
	},
): Promise<void> {
	const data = grants.map((grant) => ({
		organizationId,
		agentId,
		scope: "customer" as const,
		name: grantToolName(grant.serverId, grant.toolName),
		description: grant.description ?? "",
		inputSchema: (grant.inputSchema ?? {}) as Prisma.InputJsonValue,
		enabled: true,
	}));
	await prisma.$transaction([
		prisma.tool.deleteMany({
			where: {
				organizationId,
				agentId,
				scope: "customer",
				name: { startsWith: GRANT_PREFIX },
			},
		}),
		...(data.length
			? [prisma.tool.createMany({ data, skipDuplicates: true })]
			: []),
	]);
}
