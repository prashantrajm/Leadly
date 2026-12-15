import { z } from "@hono/zod-openapi";

// Which sign-in methods this deployment offers. The sign-in page reads it so
// it only shows buttons the API can actually complete.
export const AuthProvidersSchema = z
	.object({
		google: z.boolean(),
	})
	.openapi("AuthProviders");
export type AuthProviders = z.infer<typeof AuthProvidersSchema>;
