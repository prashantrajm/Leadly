import { slugify } from "@leadly/utils";
import { pickAvailableSlug } from "./org-slug";
import type { getPrisma } from "./prisma";

type Prisma = ReturnType<typeof getPrisma>;

export type InstanceEnv = {
	LEADLY_ADMIN_EMAIL?: string;
	LEADLY_ORG_NAME?: string;
};

// A self-hosted Leadly runs one organization. Its owner is the person whose
// email is LEADLY_ADMIN_EMAIL; everyone else joins by invitation.

export function isAdminEmail(env: InstanceEnv, email: string): boolean {
	const admin = env.LEADLY_ADMIN_EMAIL?.trim().toLowerCase();
	return Boolean(admin) && admin === email.trim().toLowerCase();
}

// Who may create an account: the admin, or someone holding a live invitation.
export async function canSignUp(
	prisma: Prisma,
	env: InstanceEnv,
	email: string,
): Promise<boolean> {
	if (isAdminEmail(env, email)) return true;
	const invitation = await prisma.invitation.findFirst({
		where: {
			email: email.trim().toLowerCase(),
			acceptedAt: null,
			revokedAt: null,
			declinedAt: null,
			expiresAt: { gt: new Date() },
		},
		select: { id: true },
	});
	return invitation !== null;
}

// The instance's organization, created on first use from LEADLY_ORG_NAME.
export async function ensureInstanceOrg(prisma: Prisma, env: InstanceEnv) {
	const existing = await prisma.organization.findFirst({
		orderBy: { createdAt: "asc" },
	});
	if (existing) return existing;
	const name = env.LEADLY_ORG_NAME?.trim() || "Leadly";
	return prisma.organization.create({
		data: { name, slug: await pickAvailableSlug(prisma, slugify(name) || "org") },
	});
}

// Make the admin the owner of the instance org. Idempotent.
export async function claimInstanceOwnership(
	prisma: Prisma,
	env: InstanceEnv,
	userId: string,
) {
	const org = await ensureInstanceOrg(prisma, env);
	await prisma.membership.upsert({
		where: { organizationId_userId: { organizationId: org.id, userId } },
		create: { organizationId: org.id, userId, role: "owner" },
		update: { role: "owner" },
	});
	return org;
}
