import {
	type AgentMcpAccess,
	type McpTool,
	type UpdateAgentMcpGrants,
	UpdateAgentMcpGrantsSchema,
} from "@leadly/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ChevronRightIcon, SaveIcon, SpinnerIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import {
	PageSection,
	PageSectionContent,
	PageSectionDescription,
	PageSectionHeader,
	PageSectionTitle,
} from "@/components/ui/page";
import { api } from "@/lib/api";

export function McpToolsSettings({ agentId }: { agentId: string }) {
	const query = useQuery({
		queryKey: ["mcp", agentId],
		queryFn: () => api.mcp.get(agentId),
	});

	if (query.isPending) return <p className="text-sm">Loading MCP tools…</p>;
	if (!query.data) {
		return (
			<p role="alert" className="text-sm text-destructive">
				Could not load MCP tools. Refresh to try again.
			</p>
		);
	}

	return (
		<PageSection>
			<PageSectionHeader>
				<PageSectionTitle>MCP tools</PageSectionTitle>
				<PageSectionDescription>
					{!query.data.configured ? (
						<>
							No MCP servers are configured. Ask your deployment administrator
							to set the <code>MCP_SERVERS</code> secret.
						</>
					) : query.data.canEdit ? (
						"Choose which tools this agent can use. New tools are off by default."
					) : (
						"Only workspace owners and admins can change tool access."
					)}
				</PageSectionDescription>
			</PageSectionHeader>
			{query.data.configured && (
				<ToolAccessEditor agentId={agentId} access={query.data} />
			)}
		</PageSection>
	);
}

function ToolAccessEditor({
	agentId,
	access,
}: {
	agentId: string;
	access: AgentMcpAccess;
}) {
	const queryClient = useQueryClient();
	const [edits, setEdits] = useState<Record<string, boolean | undefined>>({});
	const mutation = useMutation({
		mutationFn: (body: UpdateAgentMcpGrants) =>
			api.mcp.updateGrants(agentId, body),
		onSuccess: (updated) => {
			const queryKey = ["mcp", agentId];
			queryClient.setQueryData(queryKey, updated);
			setEdits({});
			queryClient.invalidateQueries({ queryKey });
		},
	});

	const { servers, staleGrants, canEdit } = access;
	const disabled = !canEdit || mutation.isPending;
	const checked = (key: string, granted: boolean) =>
		canEdit ? (edits[key] ?? granted) : granted;
	function change(key: string, granted: boolean, value: boolean) {
		mutation.reset();
		setEdits((current) => ({
			...current,
			[key]: value === granted ? undefined : value,
		}));
	}

	const tools = [
		...servers.flatMap((server) =>
			server.tools.map((tool) => ({
				serverId: server.id,
				toolName: tool.name,
				granted: tool.granted,
			})),
		),
		...staleGrants.map((grant) => ({ ...grant, granted: true })),
	];
	const dirty = tools.some(
		({ serverId, toolName, granted }) =>
			checked(`${serverId}:${toolName}`, granted) !== granted,
	);
	const body = UpdateAgentMcpGrantsSchema.safeParse({
		grants: tools
			.filter(({ serverId, toolName, granted }) =>
				checked(`${serverId}:${toolName}`, granted),
			)
			.map(({ serverId, toolName }) => ({ serverId, toolName })),
	});

	return (
		<PageSectionContent className="gap-6">
			{servers.map((server) => (
				<div key={server.id} className="space-y-3">
					<div className="flex items-center gap-2">
						<h3 className="text-sm font-medium wrap-anywhere">{server.name}</h3>
						{server.status === "ok" ? (
							<Badge variant="secondary">Connected</Badge>
						) : (
							<Badge variant="destructive">Unavailable</Badge>
						)}
					</div>
					{server.status === "error" ? (
						<p className="text-xs text-destructive wrap-anywhere">
							{server.error || "Could not load tools from this server."}
						</p>
					) : server.tools.length === 0 ? (
						<p className="text-xs text-muted-foreground">No tools available.</p>
					) : (
						server.tools.map((tool) => {
							const key = `${server.id}:${tool.name}`;
							return (
								<ToolRow
									key={key}
									name={tool.name}
									tool={tool}
									disabled={disabled}
									checked={checked(key, tool.granted)}
									onChange={(value) => change(key, tool.granted, value)}
								/>
							);
						})
					)}
				</div>
			))}
			{staleGrants.length > 0 && (
				<div className="space-y-3">
					<div>
						<h3 className="text-sm font-medium">No longer available</h3>
						{canEdit && (
							<p className="mt-1 text-xs text-muted-foreground">
								Uncheck a tool to remove its access when you save.
							</p>
						)}
					</div>
					{staleGrants.map(({ serverId, toolName }) => {
						const key = `${serverId}:${toolName}`;
						return (
							<ToolRow
								key={key}
								name={key}
								disabled={disabled}
								checked={checked(key, true)}
								onChange={(value) => change(key, true, value)}
							/>
						);
					})}
				</div>
			)}
			{canEdit && (
				<div className="flex items-center justify-end gap-3">
					{!body.success && (
						<p role="alert" className="text-sm text-destructive">
							{body.error.issues[0]?.message}
						</p>
					)}
					{mutation.isError && (
						<p role="alert" className="text-sm text-destructive">
							Could not save tool access. Try again.
						</p>
					)}
					{mutation.isSuccess && (
						<output className="text-sm text-muted-foreground">
							Tool access saved.
						</output>
					)}
					<Button
						type="button"
						variant="accent"
						size="sm"
						disabled={disabled || !dirty || !body.success}
						onClick={() => body.success && mutation.mutate(body.data)}
					>
						{mutation.isPending ? (
							<SpinnerIcon className="animate-spin" />
						) : (
							<SaveIcon />
						)}
						Save changes
					</Button>
				</div>
			)}
		</PageSectionContent>
	);
}

function ToolRow({
	name,
	tool,
	disabled,
	checked,
	onChange,
}: {
	name: string;
	tool?: McpTool;
	disabled: boolean;
	checked: boolean;
	onChange: (value: boolean) => void;
}) {
	const id = useId();
	return (
		<div className="flex items-start gap-3">
			<Checkbox
				id={id}
				className="mt-0.5"
				disabled={disabled}
				checked={checked}
				onCheckedChange={(value) => onChange(value === true)}
			/>
			<div className="min-w-0 flex-1">
				<Label htmlFor={id} className="font-mono leading-5 wrap-anywhere">
					{name}
				</Label>
				{tool?.description && (
					<p className="mt-1 text-xs text-muted-foreground wrap-anywhere">
						{tool.description}
					</p>
				)}
				{tool && (
					<Collapsible className="mt-1">
						<CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
							<ChevronRightIcon className="size-3 group-data-[state=open]:rotate-90" />
							Input schema
						</CollapsibleTrigger>
						<CollapsibleContent>
							<pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs">
								{JSON.stringify(tool.inputSchema, null, 2)}
							</pre>
						</CollapsibleContent>
					</Collapsible>
				)}
			</div>
		</div>
	);
}
