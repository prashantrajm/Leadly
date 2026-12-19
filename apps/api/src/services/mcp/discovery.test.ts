import { expect, it } from "bun:test";
import { discoverServers, type McpToolCache } from "./discovery";
import { createMcpFixture, fixtureServer } from "./test-fixture";

it("isolates discovery failures, caches only successful lists, and refreshes expired entries", async () => {
	const fixture = createMcpFixture();
	const servers = [
		fixtureServer,
		{ ...fixtureServer, id: "down", url: "https://private.test" },
	];
	const cache: McpToolCache = new Map();
	let failures = 0;
	const fetch = async (url: string, init: RequestInit) => {
		if (url !== fixtureServer.url) {
			failures++;
			throw new Error("private-token");
		}
		return fixture.fetch(url, init);
	};
	const [good, bad] = await discoverServers(servers, { fetch, cache });
	expect(good.error).toBeNull();
	expect(good.tools).toHaveLength(2);
	expect(bad.tools).toEqual([]);
	expect(bad.error).toBe("upstream_error");
	await discoverServers(servers, { fetch, cache });
	expect(fixture.requests).toHaveLength(3);
	expect(failures).toBe(2);
	cache.set("orders", { tools: [], expiresAt: Date.now() - 1 });
	expect(
		(await discoverServers([fixtureServer], { fetch, cache }))[0].tools,
	).toHaveLength(2);
	expect(fixture.requests).toHaveLength(6);
});

it("applies the discovery deadline even to a transport that ignores abort", async () => {
	const [result] = await discoverServers(
		[{ ...fixtureServer, timeoutMs: 20 }],
		{
			fetch: () => new Promise<Response>(() => {}),
		},
	);
	expect(result.error).toBe("timeout");
	expect(result.tools).toEqual([]);
});
