// Where to go after signing in: the page the app guard bounced you from,
// else the app home. Same-origin paths only, so ?redirect= can't send
// people to another site ("//evil.com", "https://…").
export function postAuthPath(redirectTo: unknown): string {
	return typeof redirectTo === "string" &&
		redirectTo.startsWith("/") &&
		!redirectTo.startsWith("//") &&
		!redirectTo.startsWith("/\\") &&
		!redirectTo.startsWith("/auth")
		? redirectTo
		: "/";
}
