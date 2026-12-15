import { SpinnerIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
	describeInvitation,
	useMyInvitations,
} from "@/hooks/use-my-invitations";
import { apiErrorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

// Signed in but not a member of this instance's workspace yet. Accounts
// only exist for the admin and invitees, so this is an invitee who hasn't
// accepted their invitation.
export function NoWorkspace() {
	const { invitations, accept, busyToken } = useMyInvitations();

	return (
		<main className="flex min-h-screen items-center justify-center bg-background p-6">
			<div className="w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-6">
				<div className="space-y-1.5">
					<h1 className="text-lg font-semibold">
						{invitations.length > 0
							? "Join your workspace"
							: "You're not in this workspace yet"}
					</h1>
					<p className="text-sm text-muted-foreground">
						{invitations.length > 0
							? "You've been invited. Join to get started."
							: "Open the invitation link your admin sent you, or ask them to invite this email address."}
					</p>
				</div>

				{invitations.length > 0 && (
					<ul className="space-y-2">
						{invitations.map((inv) => (
							<li
								key={inv.token}
								className="flex items-center gap-3 rounded-lg border border-accent-blue/30 bg-accent-blue/5 p-3"
							>
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm font-medium">
										{inv.organization.name}
									</div>
									<div className="truncate text-xs text-muted-foreground">
										{describeInvitation(inv)}
									</div>
								</div>
								<Button
									variant="accent"
									type="button"
									size="sm"
									disabled={busyToken === inv.token}
									onClick={() => accept.mutate(inv)}
								>
									{busyToken === inv.token && accept.isPending && (
										<SpinnerIcon className="mr-1.5 size-3.5 animate-spin" />
									)}
									Join
								</Button>
							</li>
						))}
					</ul>
				)}
				{accept.isError && (
					<p className="text-sm text-destructive">
						{apiErrorMessage(accept.error)}
					</p>
				)}

				<button
					type="button"
					className="text-xs text-muted-foreground hover:text-foreground"
					onClick={async () => {
						await authClient.signOut();
						window.location.href = "/";
					}}
				>
					Not you? Sign out
				</button>
			</div>
		</main>
	);
}
