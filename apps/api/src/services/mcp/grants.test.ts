import { expect, it, mock } from "bun:test";
import type { ExtendedPrismaClient } from "../../lib/prisma";
import {
	grantToolName,
	loadAgentGrants,
	parseGrantToolName,
	replaceAgentGrants,
} from "./grants";

const grant = { serverId: "orders", toolName: "lookup:order" };
const name = "mcp:orders:lookup:order";
const where = { agentId: "a", scope: "customer", name: { startsWith: "mcp:" } };

it("round trips a compound grant key and ignores malformed grants", async () => {
	expect(grantToolName(grant.serverId, grant.toolName)).toBe(name);
	expect(parseGrantToolName(name)).toEqual(grant);
	for (const invalid of [
		"capture_contact",
		"mcp:orders",
		"mcp::name",
		"mcp:orders:",
		"mcp:BAD:name",
	]) {
		expect(parseGrantToolName(invalid)).toBeNull();
	}
	const findMany = mock(async () => [{ name }, { name: "mcp:bad" }]);
	const prisma = { tool: { findMany } } as unknown as ExtendedPrismaClient;
	expect(await loadAgentGrants(prisma, "a")).toEqual([grant]);
	expect(findMany).toHaveBeenCalledWith({
		where: { ...where, enabled: true },
		select: { name: true },
	});
});

it("atomically replaces only the agent's MCP grants and permits revoking all", async () => {
	const tool = {
		deleteMany: mock(() => "delete"),
		createMany: mock(() => "create"),
	};
	const $transaction = mock(async () => {});
	const prisma = { tool, $transaction } as unknown as ExtendedPrismaClient;
	const scope = { agentId: "a", organizationId: "org" };
	const inputSchema = { type: "object" };
	await replaceAgentGrants(prisma, {
		...scope,
		grants: [{ ...grant, description: null, inputSchema }],
	});
	expect(tool.deleteMany).toHaveBeenCalledWith({
		where: { ...where, ...scope },
	});
	expect(tool.createMany).toHaveBeenCalledWith({
		data: [
			{
				...scope,
				name,
				scope: "customer",
				description: "",
				inputSchema,
				enabled: true,
			},
		],
		skipDuplicates: true,
	});
	expect($transaction).toHaveBeenCalledWith(["delete", "create"]);
	await replaceAgentGrants(prisma, { ...scope, grants: [] });
	expect($transaction).toHaveBeenLastCalledWith(["delete"]);
	expect(tool.createMany).toHaveBeenCalledTimes(1);
});
