import { describe, expect, it } from "bun:test";
import { AgentMcpAccessSchema } from "@leadly/schemas";
import type { McpDiscovery } from "../services/mcp";
import { mcpAccess, resolveGrants } from "./mcp";

const server = {
	id: "orders",
	name: "Orders",
	url: "https://example.invalid/private",
	headers: { Authorization: "Bearer secret" },
	timeoutMs: 1000,
};
const lookup = {
	name: "lookup_order",
	description: "Look up an order",
	inputSchema: { type: "object", properties: { id: { type: "string" } } },
};
const ticket = {
	name: "create_ticket",
	description: null,
	inputSchema: { type: "object" },
};
const available: McpDiscovery = {
	server,
	tools: [lookup, ticket],
	error: null,
};
const offline: McpDiscovery = { server, tools: [], error: "timeout" };
const grant = { serverId: server.id, toolName: lookup.name };
const stored = {
	name: "mcp:orders:lookup_order",
	description: "Previous description",
	inputSchema: { type: "object", required: ["orderId"] },
};

describe("MCP access", () => {
	it("exposes only public metadata and grants tools per server", () => {
		const other = { ...available, server: { ...server, id: "other" } };
		const access = mcpAccess([available, other], [grant], "member");
		expect(access).toEqual(AgentMcpAccessSchema.parse(access));
		expect(access.configured).toBe(true);
		expect(access.canEdit).toBe(false);
		expect(access.staleGrants).toEqual([]);
		expect(access.servers[0]).toEqual({
			id: "orders",
			name: "Orders",
			status: "ok",
			error: null,
			tools: [
				{ ...lookup, granted: true },
				{ ...ticket, granted: false },
			],
		});
		expect(access.servers[1].tools[0].granted).toBe(false);
	});

	it("reports stale grants for failed discovery and removed tools or servers", () => {
		const removed = { serverId: "removed", toolName: "old_tool" };
		const access = mcpAccess([offline], [grant, removed], "admin");
		expect(access.canEdit).toBe(true);
		expect(access.configured).toBe(true);
		expect(access.servers[0]).toEqual({
			id: "orders",
			name: "Orders",
			status: "error",
			error: "timeout",
			tools: [],
		});
		expect(access.staleGrants).toEqual([grant, removed]);
		const missing = { ...grant, toolName: "old_tool" };
		expect(mcpAccess([available], [missing], "admin").staleGrants).toEqual([
			missing,
		]);
	});

	it("keeps stale grants visible when MCP is unconfigured", () => {
		expect(mcpAccess([], [grant], "owner")).toEqual({
			configured: false,
			canEdit: true,
			servers: [],
			staleGrants: [grant],
		});
	});
});

describe("MCP grant replacement", () => {
	it("uses current snapshots and deduplicates the requested grants", () => {
		const create = { ...grant, toolName: ticket.name };
		expect(
			resolveGrants([available], [stored], [grant, grant, create]),
		).toEqual({
			grants: [
				{
					...grant,
					description: lookup.description,
					inputSchema: lookup.inputSchema,
				},
				{ ...create, description: null, inputSchema: ticket.inputSchema },
			],
		});
	});

	it("can retain an unavailable grant with its snapshot, or remove it", () => {
		for (const discovery of [[offline], []]) {
			const result = resolveGrants(discovery, [stored], [grant]);
			expect(result).toEqual({
				grants: [
					{
						...grant,
						description: stored.description,
						inputSchema: stored.inputSchema,
					},
				],
			});
			if ("grants" in result) {
				expect(
					mcpAccess(discovery, result.grants, "owner").staleGrants,
				).toEqual([grant]);
			}
			expect(resolveGrants(discovery, [stored], [])).toEqual({ grants: [] });
		}
	});

	it("rejects the whole update for an unknown server or tool, including during outages", () => {
		expect(
			resolveGrants([available], [], [grant, { ...grant, serverId: "other" }]),
		).toEqual({ error: 'Unknown MCP tool "lookup_order" on server "other".' });
		expect(
			resolveGrants([available], [stored], [{ ...grant, toolName: "new" }]),
		).toEqual({ error: 'Unknown MCP tool "new" on server "orders".' });
		expect(resolveGrants([offline], [], [grant])).toEqual({
			error: 'Unknown MCP tool "lookup_order" on server "orders".',
		});
	});
});
