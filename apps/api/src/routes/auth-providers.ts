import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { AuthProvidersSchema } from "@leadly/schemas";
import { isGoogleSignInEnabled } from "../lib/auth";
import type { AppEnv } from "../types";

// Public: the sign-in page calls it before anyone is signed in.
export const authProvidersApp = new OpenAPIHono<AppEnv>();

const providersRoute = createRoute({
	method: "get",
	path: "/",
	tags: ["Auth"],
	responses: {
		200: {
			content: { "application/json": { schema: AuthProvidersSchema } },
			description: "Sign-in methods this deployment offers",
		},
	},
});

authProvidersApp.openapi(providersRoute, (c) =>
	c.json({ google: isGoogleSignInEnabled(c.env) }, 200),
);
