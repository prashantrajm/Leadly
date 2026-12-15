import { zodResolver } from "@hookform/resolvers/zod";
import {
	UpdateOrganizationSchema,
	type Organization,
	type UpdateOrganization,
} from "@leadly/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { SaveIcon, SpinnerIcon } from "@/components/icons";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import {
	Form,
	FormControl,
	FormDescription,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
	Page,
	PageContent,
	PageSection,
	PageSectionDescription,
	PageSectionHeader,
	PageSectionTitle,
	PageToolbar,
} from "@/components/ui/page";
import { Skeleton } from "@/components/ui/skeleton";
import {
	SettingsCard,
	SettingsCardFooter,
	SettingsRow,
	SettingsRowControl,
	SettingsRowDescription,
	SettingsRowLabel,
	SettingsRowTitle,
} from "@/components/ui/settings";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DeleteWorkspaceCard } from "@/components/dashboard/delete-workspace-card";
import { MembersSettings } from "@/components/dashboard/members-settings";
import { useCurrentOrg } from "@/hooks/use-current-org";
import { api, LeadlyApiError } from "@/lib/api";
import { useSession } from "@/lib/auth-client";

export const Route = createFileRoute("/$orgSlug/settings/")({
	component: OrgSettings,
});

function OrgSettings() {
	const { currentOrg, isLoading } = useCurrentOrg();

	if (isLoading) {
		return (
			<Page>
				<PageContent width="narrow">
					<Skeleton className="h-72 rounded-xl" />
				</PageContent>
			</Page>
		);
	}

	if (!currentOrg) {
		return (
			<Page>
				<PageContent width="narrow">
					<p className="text-sm text-muted-foreground">No organization.</p>
				</PageContent>
			</Page>
		);
	}

	return (
		<Page>
			<Tabs defaultValue="general" className="flex-1 gap-0">
				<PageToolbar>
					<TabsList>
						<TabsTrigger value="general">General</TabsTrigger>
						<TabsTrigger value="members">Members</TabsTrigger>
					</TabsList>
				</PageToolbar>

				<PageContent width="narrow">
					<TabsContent value="general">
						<GeneralTab orgId={currentOrg.id} />
						<OwnerDangerZone org={currentOrg} />
					</TabsContent>
					<TabsContent value="members">
						<MembersSettings orgId={currentOrg.id} />
					</TabsContent>
				</PageContent>
			</Tabs>
		</Page>
	);
}

// Only owners can delete the workspace (the API enforces it too).
function OwnerDangerZone({ org }: { org: Organization }) {
	const { data: session } = useSession();
	const q = useQuery({
		queryKey: ["org", org.id],
		queryFn: () => api.orgs.get(org.id),
	});
	const isOwner =
		q.data?.memberships.find((m) => m.userId === session?.user?.id)?.role ===
		"owner";
	return isOwner ? <DeleteWorkspaceCard org={org} /> : null;
}

// ---------------------------------------------------------------------------
// General — name + slug
// ---------------------------------------------------------------------------

function GeneralTab({ orgId }: { orgId: string }) {
	const queryClient = useQueryClient();
	const { orgSlug } = Route.useParams();
	const navigate = useNavigate();
	const q = useQuery({
		queryKey: ["org", orgId],
		queryFn: () => api.orgs.get(orgId),
	});

	const form = useForm<UpdateOrganization>({
		resolver: zodResolver(UpdateOrganizationSchema),
		defaultValues: { name: "", slug: "" },
	});

	useEffect(() => {
		if (q.data) form.reset({ name: q.data.name, slug: q.data.slug });
	}, [q.data, form]);

	const mutation = useMutation({
		mutationFn: (body: UpdateOrganization) => api.orgs.update(orgId, body),
		onSuccess: (updated) => {
			// The slug is the workspace URL. Patch the cached org list first so
			// the layout recognises the new slug, then move to it.
			queryClient.setQueryData<Organization[]>(["orgs"], (orgs) =>
				orgs?.map((o) => (o.id === updated.id ? updated : o)),
			);
			queryClient.invalidateQueries({ queryKey: ["org", orgId] });
			queryClient.invalidateQueries({ queryKey: ["orgs"] });
			form.reset(form.getValues());
			if (updated.slug !== orgSlug) {
				navigate({
					to: "/$orgSlug/settings",
					params: { orgSlug: updated.slug },
					replace: true,
				});
			}
		},
	});

	if (q.isLoading) return <Skeleton className="h-72 rounded-xl" />;
	if (q.isError || !q.data) return <ErrorRow err={q.error} />;

	return (
		<PageSection variant="grouped">
			<PageSectionHeader>
				<PageSectionTitle>General</PageSectionTitle>
				<PageSectionDescription>
					How the workspace appears in the dashboard.
				</PageSectionDescription>
			</PageSectionHeader>
			<Form {...form}>
				<form onSubmit={form.handleSubmit((v) => mutation.mutate(v))}>
					<SettingsCard>
						<FormField
							control={form.control}
							name="name"
							render={({ field }) => (
								<FormItem asChild>
									<SettingsRow>
										<SettingsRowLabel>
											<SettingsRowTitle asChild>
												<FormLabel>Name</FormLabel>
											</SettingsRowTitle>
											<SettingsRowDescription>
												Shown in the sidebar and on invitations.
											</SettingsRowDescription>
										</SettingsRowLabel>
										<SettingsRowControl>
											<FormControl>
												<Input
													placeholder="Acme, Inc."
													{...field}
													value={field.value ?? ""}
												/>
											</FormControl>
											<FormMessage />
										</SettingsRowControl>
									</SettingsRow>
								</FormItem>
							)}
						/>
						<FormField
							control={form.control}
							name="slug"
							render={({ field }) => (
								<FormItem asChild>
									<SettingsRow>
										<SettingsRowLabel>
											<SettingsRowTitle asChild>
												<FormLabel>Workspace URL</FormLabel>
											</SettingsRowTitle>
											<SettingsRowDescription asChild>
												<FormDescription>
													Your dashboard lives at /{field.value || "…"}.
													Lowercase letters, numbers, and dashes. Changing it
													breaks links to the old URL.
												</FormDescription>
											</SettingsRowDescription>
										</SettingsRowLabel>
										<SettingsRowControl>
											<FormControl>
												<Input
													className="font-mono"
													placeholder="acme"
													{...field}
													value={field.value ?? ""}
												/>
											</FormControl>
											<FormMessage />
										</SettingsRowControl>
									</SettingsRow>
								</FormItem>
							)}
						/>
						<SettingsCardFooter>
							{mutation.isError && (
								<div className="mr-auto">
									<ErrorRow err={mutation.error} />
								</div>
							)}
							<Button
								variant="accent"
								type="submit"
								size="sm"
								disabled={!form.formState.isDirty || mutation.isPending}
							>
								{mutation.isPending ? (
									<SpinnerIcon className="animate-spin" />
								) : (
									<SaveIcon />
								)}
								Save changes
							</Button>
						</SettingsCardFooter>
					</SettingsCard>
				</form>
			</Form>
		</PageSection>
	);
}

// ---------------------------------------------------------------------------

function ErrorRow({ err }: { err: unknown }) {
	return (
		<p className="text-sm text-destructive">
			{err instanceof LeadlyApiError
				? `API ${err.status}: ${err.bodyText.slice(0, 200) || err.message}`
				: err instanceof Error
					? err.message
					: "Action failed."}
		</p>
	);
}
