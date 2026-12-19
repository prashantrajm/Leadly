import { expect, it, spyOn } from "bun:test";
import { parseMcpServers } from "./config";
import { fixtureServer } from "./test-fixture";

it("disables MCP for unset or empty config", () => {
	for (const MCP_SERVERS of [undefined, "", "  ", "[]"]) {
		expect(parseMcpServers({ MCP_SERVERS })).toEqual([]);
	}
});

it("defaults and clamps timeouts and preserves configured headers", () => {
	const servers = parseMcpServers({
		MCP_SERVERS: JSON.stringify([
			{ ...fixtureServer, timeoutMs: undefined },
			{ ...fixtureServer, id: "svc-a", timeoutMs: -1 },
			{ ...fixtureServer, id: "svc_b", timeoutMs: 60_000 },
		]),
	});
	expect(servers[0]).toEqual({ ...fixtureServer, timeoutMs: 10_000 });
	expect(servers.map((s) => s.timeoutMs)).toEqual([10_000, 1000, 30_000]);
});

it("skips invalid entries and duplicate IDs without logging secret values", () => {
	const warn = spyOn(console, "warn").mockImplementation(() => {});
	try {
		for (const MCP_SERVERS of [
			"{private-token",
			JSON.stringify(fixtureServer),
		]) {
			expect(parseMcpServers({ MCP_SERVERS })).toEqual([]);
		}
		const invalid = [
			{ id: "Wrong ID" },
			{ name: "" },
			{ url: "private-token" },
			{ url: "file:///private-token" },
			{ url: "https://user:private-token@example.test" },
			{ headers: { key: 1 } },
			{ headers: { key: "private-token\n" } },
			{ timeoutMs: "1000" },
		];
		const entries = invalid.map((row, i) => ({
			...fixtureServer,
			id: `bad-${i}`,
			...row,
		}));
		const servers = parseMcpServers({
			MCP_SERVERS: JSON.stringify([...entries, fixtureServer, fixtureServer]),
		});
		expect(servers).toEqual([fixtureServer]);
		expect(warn).toHaveBeenCalled();
		expect(JSON.stringify(warn.mock.calls)).not.toMatch(
			/private-token|example\.test|Authorization/,
		);
	} finally {
		warn.mockRestore();
	}
});
