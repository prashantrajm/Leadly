import { createFileRoute } from "@tanstack/react-router";
import { NoWorkspace } from "@/components/dashboard/no-workspace";
import { enterDashboard } from "@/lib/dashboard-entry";

export const Route = createFileRoute("/dashboard/")({
	beforeLoad: ({ context, location }) =>
		enterDashboard({
			queryClient: context.queryClient,
			rest: "",
			searchStr: location.searchStr,
			pathname: location.pathname,
		}),
	// Only reached when the user isn't in the workspace yet.
	component: NoWorkspace,
});
