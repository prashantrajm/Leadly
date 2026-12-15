import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { LlmProviders } from "@leadly/schemas";
import type { AuthUser } from "../middleware/auth";
import { getPrisma } from "../lib/prisma";
import type { AppEnv } from "../types";
import { agentsApp, orgAgentsApp } from "./agents";
import { llmApp } from "./llm";
import type { ProviderEnv } from "../services/llm/providers";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) throw new Error("DATABASE_URL not set");

const prisma = getPrisma(DATABASE_URL);

function makeApp(
	user: AuthUser | null,
	keys: ProviderEnv = { OPENROUTER_API_KEY: "dummy" },
) {
	const app = new OpenAPIHono<AppEnv>();
	app.use("*", async (c, next) => {
		// biome-ignore lint/suspicious/noExplicitAny: shoehorning a partial env for the test
		(c as any).env = { DATABASE_URL, ...keys };
		if (user) c.set("user", user);
		else return c.json({ error: "Unauthorized" }, 401);
		return next();
	});
	app.route("/orgs/:orgId/agents", orgAgentsApp);
	app.route("/agents", agentsApp);
	app.route("/llm", llmApp);
	return app;
}

const tag = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let owner: AuthUser;
let outsider: AuthUser;
let orgId: string;
let agentId: string;

beforeAll(async () => {
	for (const role of ["owner", "outsider"]) {
		const id = `${tag}-${role}`;
		await prisma.user.create({
			data: {
				id,
				name: id,
				email: `${id}@test.local`,
				emailVerified: true,
			},
		});
	}
	owner = mkUser(`${tag}-owner`);
	outsider = mkUser(`${tag}-outsider`);

	const org = await prisma.organization.create({
		data: {
			name: `Org ${tag}`,
			slug: `org-${tag}`,
			memberships: { create: { userId: owner.id, role: "owner" } },
		},
	});
	orgId = org.id;

	const agent = await prisma.agent.create({
		data: {
			organizationId: orgId,
			name: `Seed Agent ${tag}`,
			slug: `seed-agent-${tag}`,
		},
	});
	agentId = agent.id;
});

afterAll(async () => {
	await prisma.organization
		.deleteMany({ where: { slug: { startsWith: `org-${tag}` } } })
		.catch(() => {});
	await prisma.user
		.deleteMany({ where: { id: { startsWith: tag } } })
		.catch(() => {});
});

describe("provider selection", () => {
	const headers = { "content-type": "application/json" };
	const keys = { OPENAI_API_KEY: "dummy", ANTHROPIC_API_KEY: "dummy" };

	it("returns only configured public metadata and the embedding warning", async () => {
		const app = makeApp(owner, {
			OPENAI_API_KEY: " ",
			ANTHROPIC_API_KEY: "dummy",
		});
		const response = await app.request("/llm/providers");
		expect(response.status).toBe(200);
		expect((await response.json()) as LlmProviders).toEqual({
			providers: [
				{
					id: "anthropic",
					displayName: "Anthropic",
					defaultModel: "claude-haiku-4-5",
					suggestedModels: ["claude-haiku-4-5", "claude-sonnet-4-6"],
					supportsEmbeddings: false,
				},
			],
			embeddingSource: null,
			embeddingWarning: expect.stringContaining("KB retrieval"),
		});
		const mixed = await makeApp(owner, keys).request("/llm/providers");
		expect(await mixed.json()).toMatchObject({
			embeddingSource: "openai",
			embeddingWarning: null,
		});
	});

	it("defaults to the first configured provider and resets model on provider change", async () => {
		const app = makeApp(owner, keys);
		const created = await app.request(`/orgs/${orgId}/agents`, {
			method: "POST",
			headers,
			body: JSON.stringify({ name: "Defaults" }),
		});
		expect(created.status).toBe(201);
		const agent = (await created.json()) as { id: string };
		expect(agent).toMatchObject({
			defaultProvider: "openai",
			defaultModel: "gpt-4.1-mini",
		});
		const updated = await app.request(`/agents/${agent.id}`, {
			method: "PATCH",
			headers,
			body: JSON.stringify({ defaultProvider: "anthropic" }),
		});
		expect(await updated.json()).toMatchObject({
			defaultProvider: "anthropic",
			defaultModel: "claude-haiku-4-5",
		});
	});

	it("allows unrelated edits after the deployment drops a provider key", async () => {
		const response = await makeApp(owner, keys).request(`/agents/${agentId}`, {
			method: "PATCH",
			headers,
			body: JSON.stringify({ greeting: "Still here." }),
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			defaultProvider: "openrouter",
			greeting: "Still here.",
		});
	});

	it("lists stored IDs that have been removed from the catalog", async () => {
		const agent = await prisma.agent.create({
			data: {
				organizationId: orgId,
				name: "Legacy",
				slug: "legacy",
				defaultProvider: "retired",
			},
		});
		const response = await makeApp(owner).request(`/orgs/${orgId}/agents`);
		expect(response.status).toBe(200);
		expect(await response.json()).toContainEqual(
			expect.objectContaining({ id: agent.id, defaultProvider: "retired" }),
		);
	});

	it("rejects an unconfigured provider on create and update", async () => {
		for (const method of ["POST", "PATCH"]) {
			const path =
				method === "POST" ? `/orgs/${orgId}/agents` : `/agents/${agentId}`;
			const res = await makeApp(owner).request(path, {
				method,
				headers,
				body: JSON.stringify({
					name: "Unavailable",
					defaultProvider: "openai",
				}),
			});
			expect(res.status).toBe(400);
			expect((await res.json()) as { error: string }).toEqual({
				error: expect.stringContaining('"openai" is not configured'),
			});
		}
	});
});

// ---------- list ----------

describe("GET /orgs/:orgId/agents", () => {
	it("returns agents for a member", async () => {
		const res = await makeApp(owner).request(`/orgs/${orgId}/agents`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as Array<{ id: string }>;
		expect(body.some((a) => a.id === agentId)).toBe(true);
	});

	it("returns 403 for outsider", async () => {
		const res = await makeApp(outsider).request(`/orgs/${orgId}/agents`);
		expect(res.status).toBe(403);
	});
});

// ---------- create ----------

describe("POST /orgs/:orgId/agents", () => {
	it("creates an agent and slugifies the name", async () => {
		const res = await makeApp(owner).request(`/orgs/${orgId}/agents`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: `Acme Support ${tag}` }),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as { id: string; slug: string };
		expect(body.slug).toMatch(new RegExp(`^acme-support-`));
	});

	it("rejects too-short name with 400", async () => {
		const res = await makeApp(owner).request(`/orgs/${orgId}/agents`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: "x" }),
		});
		expect(res.status).toBe(400);
	});

	it("rejects bad accentColor with 400", async () => {
		const res = await makeApp(owner).request(`/orgs/${orgId}/agents`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: `Coloured ${tag}`, accentColor: "blue" }),
		});
		expect(res.status).toBe(400);
	});

	it("returns 403 for outsider", async () => {
		const res = await makeApp(outsider).request(`/orgs/${orgId}/agents`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: `Hacked ${tag}` }),
		});
		expect(res.status).toBe(403);
	});
});

// ---------- get / patch / delete ----------

describe("GET /agents/:agentId", () => {
	it("returns the agent for a member", async () => {
		const res = await makeApp(owner).request(`/agents/${agentId}`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { id: string };
		expect(body.id).toBe(agentId);
	});

	it("returns 403 for outsider", async () => {
		const res = await makeApp(outsider).request(`/agents/${agentId}`);
		expect(res.status).toBe(403);
	});

	it("returns 404 for unknown agent id", async () => {
		const res = await makeApp(owner).request(`/agents/does-not-exist`);
		expect(res.status).toBe(404);
	});
});

describe("PATCH /agents/:agentId", () => {
	it("updates greeting and maxTurns", async () => {
		const res = await makeApp(owner).request(`/agents/${agentId}`, {
			method: "PATCH",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ greeting: "Welcome!", maxTurns: 100 }),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as { greeting: string; maxTurns: number };
		expect(body.greeting).toBe("Welcome!");
		expect(body.maxTurns).toBe(100);
	});

	it("rejects invalid slug regex", async () => {
		const res = await makeApp(owner).request(`/agents/${agentId}`, {
			method: "PATCH",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ slug: "Bad Slug" }),
		});
		expect(res.status).toBe(400);
	});

	it("returns 403 for outsider", async () => {
		const res = await makeApp(outsider).request(`/agents/${agentId}`, {
			method: "PATCH",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ greeting: "Hacked" }),
		});
		expect(res.status).toBe(403);
	});
});

describe("DELETE /agents/:agentId", () => {
	it("deletes when caller is a member", async () => {
		// Create a throwaway agent so the rest of the suite still has agentId.
		const tmp = await prisma.agent.create({
			data: {
				organizationId: orgId,
				name: `Tmp ${tag}`,
				slug: `tmp-${tag}-${Math.random().toString(36).slice(2, 6)}`,
			},
		});
		const res = await makeApp(owner).request(`/agents/${tmp.id}`, {
			method: "DELETE",
		});
		expect(res.status).toBe(200);
		const after = await prisma.agent.findUnique({ where: { id: tmp.id } });
		expect(after).toBeNull();
	});

	it("returns 403 for outsider", async () => {
		const res = await makeApp(outsider).request(`/agents/${agentId}`, {
			method: "DELETE",
		});
		expect(res.status).toBe(403);
	});
});

function mkUser(id: string): AuthUser {
	return { id, name: id, email: `${id}@test.local`, image: null };
}
