import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { canSignUp, claimInstanceOwnership, isAdminEmail } from "./instance";
import { getPrisma } from "./prisma";

type AuthEnv = {
	DATABASE_URL: string;
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL?: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	CORS_ORIGIN?: string;
	LEADLY_ADMIN_EMAIL?: string;
	LEADLY_ORG_NAME?: string;
};

export function isGoogleSignInEnabled(env: {
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
}): boolean {
	return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export const getAuth = (env: AuthEnv) => {
	const prisma = getPrisma(env.DATABASE_URL);

	return betterAuth({
		database: prismaAdapter(prisma, {
			provider: "postgresql",
		}),
		secret: env.BETTER_AUTH_SECRET,
		baseURL: env.BETTER_AUTH_URL,
		trustedOrigins: env.CORS_ORIGIN
			? env.CORS_ORIGIN.split(",")
					.map((o) => o.trim())
					.filter(Boolean)
			: [],
		user: {
			additionalFields: {
				isOnboarded: {
					type: "boolean",
					required: false,
					defaultValue: false,
					input: false,
				},
			},
		},
		session: {
			cookieCache: {
				enabled: true,
				maxAge: 5 * 60,
			},
		},
		emailAndPassword: {
			enabled: true,
		},
		socialProviders: isGoogleSignInEnabled(env)
			? {
					google: {
						clientId: env.GOOGLE_CLIENT_ID as string,
						clientSecret: env.GOOGLE_CLIENT_SECRET as string,
					},
				}
			: {},
		databaseHooks: {
			user: {
				create: {
					before: async (user) => {
						if (!(await canSignUp(prisma, env, user.email))) {
							throw new APIError("FORBIDDEN", {
								message:
									"Sign-up is invite-only. Ask your Leadly admin for an invitation.",
							});
						}
					},
					after: async (user) => {
						if (isAdminEmail(env, user.email)) {
							await claimInstanceOwnership(prisma, env, user.id);
						}
					},
				},
			},
		},
		advanced: {
			defaultCookieAttributes: {
				sameSite: "none",
				secure: true,
				httpOnly: true,
			},
		},
	});
};
