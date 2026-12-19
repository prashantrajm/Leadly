// @vitest-environment jsdom

import type { AgentMcpAccess } from "@leadly/schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { McpToolsSettings } from "./mcp-tools-settings";

const lookup = { serverId: "orders", toolName: "lookup_order" };
const ticket = { serverId: "orders", toolName: "create_ticket" };
const stale = { serverId: "archive", toolName: "old_tool" };
const access: AgentMcpAccess = {
	configured: true,
	canEdit: true,
	servers: [
		{
			id: "orders",
			name: "Order service",
			status: "ok",
			error: null,
			tools: [
				{
					name: lookup.toolName,
					description: "Find an order",
					inputSchema: { type: "object" },
					granted: true,
				},
				{
					name: ticket.toolName,
					description: null,
					inputSchema: {},
					granted: false,
				},
			],
		},
		{
			id: "archive",
			name: "Archive",
			status: "error",
			error: "Server timed out.",
			tools: [],
		},
	],
	staleGrants: [stale],
};

function renderSettings(data = access) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const get = vi.spyOn(api.mcp, "get").mockResolvedValue(data);
	const update = vi.spyOn(api.mcp, "updateGrants").mockResolvedValue(data);
	render(
		<QueryClientProvider client={client}>
			<McpToolsSettings agentId="agent-a" />
		</QueryClientProvider>,
	);
	return { get, update };
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("McpToolsSettings", () => {
	it("explains how to configure servers without showing access controls", async () => {
		renderSettings({ ...access, configured: false, servers: [] });
		expect(await screen.findByText("MCP_SERVERS")).toBeTruthy();
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.queryByRole("checkbox")).toBeNull();
	});

	it("shows only granted tools as checked and keeps schemas readable for members", async () => {
		renderSettings({ ...access, canEdit: false });
		expect(await screen.findByText(/Only workspace owners/)).toBeTruthy();
		expect(screen.getByText("Server timed out.")).toBeTruthy();
		expect(screen.getByText("Find an order")).toBeTruthy();
		expect(
			screen
				.getByRole("checkbox", { name: lookup.toolName })
				.getAttribute("aria-checked"),
		).toBe("true");
		expect(
			screen
				.getByRole("checkbox", { name: ticket.toolName })
				.getAttribute("aria-checked"),
		).toBe("false");
		for (const box of screen.getAllByRole("checkbox")) {
			expect(box.hasAttribute("disabled")).toBe(true);
		}
		expect(screen.queryByText("Save changes")).toBeNull();
		fireEvent.click(screen.getAllByText("Input schema")[0]);
		expect(screen.getByText(/"type": "object"/).textContent).toBe(
			'{\n  "type": "object"\n}',
		);
	});

	it("saves a full replacement, preserving unavailable grants and refreshing access", async () => {
		const { get, update } = renderSettings();
		const save = await screen.findByRole("button", { name: "Save changes" });
		expect(save.hasAttribute("disabled")).toBe(true);
		fireEvent.click(screen.getByRole("checkbox", { name: ticket.toolName }));
		expect(update).not.toHaveBeenCalled();
		const updated = {
			...access,
			servers: access.servers.map((server) => ({
				...server,
				tools: server.tools.map((tool) => ({ ...tool, granted: true })),
			})),
		};
		get.mockResolvedValue(updated);
		let finishSave!: (result: AgentMcpAccess) => void;
		update.mockReturnValueOnce(
			new Promise((resolve) => {
				finishSave = resolve;
			}),
		);
		fireEvent.click(save);
		await waitFor(() => expect(save.hasAttribute("disabled")).toBe(true));
		expect(
			screen
				.getByRole("checkbox", { name: ticket.toolName })
				.hasAttribute("disabled"),
		).toBe(true);
		finishSave(updated);
		expect(await screen.findByRole("status")).toBeTruthy();
		expect(update).toHaveBeenCalledWith("agent-a", {
			grants: [lookup, ticket, stale],
		});
		expect(get).toHaveBeenCalledTimes(2);
		expect(save.hasAttribute("disabled")).toBe(true);
		expect(
			screen
				.getByRole("checkbox", { name: ticket.toolName })
				.getAttribute("aria-checked"),
		).toBe("true");
	});

	it("keeps removals staged on failure and allows retrying an empty grant list", async () => {
		const { update } = renderSettings();
		update.mockRejectedValueOnce(new Error("Save failed"));
		const save = await screen.findByRole("button", { name: "Save changes" });
		fireEvent.click(screen.getByRole("checkbox", { name: "archive:old_tool" }));
		fireEvent.click(screen.getByRole("checkbox", { name: lookup.toolName }));
		fireEvent.click(save);
		expect(await screen.findByRole("alert")).toBeTruthy();
		fireEvent.click(save);
		await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
		expect(update).toHaveBeenLastCalledWith("agent-a", { grants: [] });
	});
});
