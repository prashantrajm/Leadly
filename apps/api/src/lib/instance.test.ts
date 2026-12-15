// Pure unit test — the Prisma client is stubbed, no database involved.
import { describe, expect, it } from "bun:test";
import { canSignUp, isAdminEmail } from "./instance";

const env = { LEADLY_ADMIN_EMAIL: " Owner@Example.com " };

function stubPrisma(invitedEmails: string[]) {
	const lookups: string[] = [];
	const prisma = {
		invitation: {
			findFirst: async ({ where }: { where: { email: string } }) => {
				lookups.push(where.email);
				return invitedEmails.includes(where.email) ? { id: "inv" } : null;
			},
		},
	} as unknown as Parameters<typeof canSignUp>[0];
	return { prisma, lookups };
}

describe("isAdminEmail", () => {
	it("matches the admin email ignoring case and whitespace", () => {
		expect(isAdminEmail(env, "owner@example.COM")).toBe(true);
	});

	it("rejects other emails", () => {
		expect(isAdminEmail(env, "someone@example.com")).toBe(false);
	});

	it("matches nobody when no admin is configured", () => {
		expect(isAdminEmail({}, "owner@example.com")).toBe(false);
		expect(isAdminEmail({ LEADLY_ADMIN_EMAIL: " " }, "")).toBe(false);
	});
});

describe("canSignUp", () => {
	it("lets the admin sign up without an invitation", async () => {
		const { prisma, lookups } = stubPrisma([]);
		expect(await canSignUp(prisma, env, "owner@example.com")).toBe(true);
		expect(lookups).toEqual([]);
	});

	it("lets an invited email sign up", async () => {
		const { prisma, lookups } = stubPrisma(["teammate@example.com"]);
		expect(await canSignUp(prisma, env, "Teammate@Example.com")).toBe(true);
		expect(lookups).toEqual(["teammate@example.com"]);
	});

	it("blocks everyone else", async () => {
		const { prisma } = stubPrisma([]);
		expect(await canSignUp(prisma, env, "stranger@example.com")).toBe(false);
	});
});
