import { isReservedOrgSlug } from "@leadly/schemas";
import type { getPrisma } from "./prisma";

type Prisma = ReturnType<typeof getPrisma>;

// Pick a slug for a new org. A slug that's taken or reserved (it would
// shadow a top-level web page like /pricing) gets a 6-char random suffix.
// Collisions after the suffix are vanishingly rare; the unique index
// surfaces them as an error rather than us looping.
export async function pickAvailableSlug(prisma: Prisma, base: string) {
	if (!isReservedOrgSlug(base)) {
		const existing = await prisma.organization.findUnique({
			where: { slug: base },
			select: { id: true },
		});
		if (!existing) return base;
	}
	const suffix = Math.random().toString(36).slice(2, 8);
	return `${base}-${suffix}`;
}
