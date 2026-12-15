import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { DashboardSidebar } from "@/components/dashboard/dashboard-sidebar";
import { NoWorkspace } from "@/components/dashboard/no-workspace";
import { LandingPage } from "@/components/landing/landing-page";
import { PageTitle } from "@/components/dashboard/page-title";
import { ModeToggle } from "@/components/mode-toggle";
import { useCurrentOrg } from "@/hooks/use-current-org";
import { getCachedSession } from "@/lib/auth-client";
import {
	SidebarInset,
	SidebarProvider,
	SidebarTrigger,
} from "@/components/ui/sidebar";

export const Route = createFileRoute("/_app")({
	beforeLoad: async ({ location }) => {
		// Better Auth is the source of truth — call it in beforeLoad so the
		// guard runs on every dashboard route, including refresh and direct
		// navigation. Signed-out visitors see the landing page at / and are
		// sent to /auth from anywhere else, remembering where they were headed.
		const session = await getCachedSession();
		if (!session.data?.user) {
			if (location.pathname === "/") return { signedIn: false };
			throw redirect({
				to: "/auth",
				search: { redirect: location.pathname },
			});
		}
		return { signedIn: true };
	},
	component: AppRoot,
});

function AppRoot() {
	const { signedIn } = Route.useRouteContext();
	return signedIn ? <DashboardLayout /> : <LandingPage />;
}

function DashboardLayout() {
	const { currentOrg, isLoading } = useCurrentOrg();

	if (!isLoading && !currentOrg) return <NoWorkspace />;

	return (
		<SidebarProvider>
			<DashboardSidebar />
			{/* On desktop the inset panel scrolls itself so the frame stays put. */}
			<SidebarInset
				data-scroll-restoration-id="dashboard-main"
				className="md:h-[calc(100svh-1rem)] md:overflow-y-auto"
			>
				<header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/60 bg-background/80 px-4 backdrop-blur">
					<SidebarTrigger className="-ml-1" />
					<div className="h-4 w-px bg-border/60" />
					<PageTitle />
					<div className="ml-auto">
						<ModeToggle />
					</div>
				</header>
				{/* Pages own their gutters (see components/ui/page.tsx) so lists and
				    split views can run edge to edge. */}
				<main className="flex min-h-0 flex-1 flex-col">
					<Outlet />
				</main>
			</SidebarInset>
		</SidebarProvider>
	);
}
