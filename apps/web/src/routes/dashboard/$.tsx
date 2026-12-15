import { createFileRoute, redirect } from "@tanstack/react-router";

// Old /dashboard/… links: the app now lives at the root.
export const Route = createFileRoute("/dashboard/$")({
	beforeLoad: ({ params, location }) => {
		throw redirect({
			href: `/${params._splat ?? ""}${location.searchStr}`,
			replace: true,
		});
	},
});
