// Pure unit test — the Prisma client is stubbed, no database involved.
import { describe, expect, it } from "bun:test";
import { pickAvailableSlug } from "./org-slug";

function stubPrisma(takenSlugs: string[]) {
	const calls: string[] = [];
	const prisma = {
		organization: {
			findUnique: async ({ where }: { where: { slug: string } }) => {
				calls.push(where.slug);
				return takenSlugs.includes(where.slug) ? { id: "x" } : null;
			},
		},
	} as unknown as Parameters<typeof pickAvailableSlug>[0];
	return { prisma, calls };
}

describe("pickAvailableSlug", () => {
	it("keeps a free slug as-is", async () => {
		const { prisma } = stubPrisma([]);
		expect(await pickAvailableSlug(prisma, "acme")).toBe("acme");
	});

	it("suffixes a taken slug", async () => {
		const { prisma } = stubPrisma(["acme"]);
		expect(await pickAvailableSlug(prisma, "acme")).toMatch(/^acme-[a-z0-9]+$/);
	});

	it("suffixes a reserved slug without looking it up", async () => {
		const { prisma, calls } = stubPrisma([]);
		expect(await pickAvailableSlug(prisma, "pricing")).toMatch(/^pricing-[a-z0-9]+$/);
		expect(calls).toEqual([]);
	});
});
