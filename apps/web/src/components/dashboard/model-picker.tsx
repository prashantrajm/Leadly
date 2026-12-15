import type { Agent } from "@leadly/api-client";
import type { LlmProvider } from "@leadly/schemas";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useLlmProviders } from "@/hooks/use-llm-providers";

type Selection = Pick<Agent, "defaultProvider" | "defaultModel">;

export function ModelPicker({
	defaultProvider,
	defaultModel,
	onChange,
}: Selection & {
	onChange: (selection: {
		defaultProvider: LlmProvider;
		defaultModel: string;
	}) => void;
}) {
	const id = useId();
	const query = useLlmProviders();
	const providers = query.data?.providers ?? [];
	const selected = providers.find((p) => p.id === defaultProvider);
	if (query.isPending) return <p className="text-sm">Loading providers…</p>;
	if (query.isError || !providers.length) {
		return (
			<p role="alert" className="text-sm text-destructive">
				{query.isError
					? "Could not load providers. Refresh to try again."
					: "No LLM provider is configured on this deployment."}
			</p>
		);
	}

	return (
		<>
			<div className="space-y-2">
				<Label htmlFor={`${id}-provider`}>Provider</Label>
				<Select
					value={selected?.id ?? ""}
					onValueChange={(value) => {
						const next = providers.find((p) => p.id === value);
						if (next && next !== selected) {
							onChange({
								defaultProvider: next.id,
								defaultModel: next.defaultModel,
							});
						}
					}}
				>
					<SelectTrigger id={`${id}-provider`} className="w-full">
						<SelectValue placeholder="Choose a configured provider" />
					</SelectTrigger>
					<SelectContent>
						{providers.map((p) => (
							<SelectItem key={p.id} value={p.id}>
								{p.displayName}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{!selected && (
					<p role="alert" className="text-xs text-destructive">
						{defaultProvider} is no longer configured. Choose another provider.
					</p>
				)}
			</div>
			<div className="space-y-2">
				<Label htmlFor={`${id}-model`}>Model ID</Label>
				<Input
					id={`${id}-model`}
					className="font-mono text-sm"
					disabled={!selected}
					required
					maxLength={120}
					value={defaultModel}
					onChange={(e) => {
						if (selected)
							onChange({
								defaultProvider: selected.id,
								defaultModel: e.target.value,
							});
					}}
				/>
				{selected && (
					<>
						<p className="text-xs text-muted-foreground">
							Choose a suggestion or enter a custom model ID.
						</p>
						<div className="flex flex-wrap gap-1.5">
							{selected.suggestedModels.map((model) => (
								<button
									key={model}
									type="button"
									aria-pressed={model === defaultModel}
									className="rounded-md border px-2 py-1 font-mono text-xs hover:bg-muted aria-pressed:border-accent aria-pressed:bg-accent/10"
									onClick={() =>
										onChange({
											defaultProvider: selected.id,
											defaultModel: model,
										})
									}
								>
									{model}
								</button>
							))}
						</div>
					</>
				)}
			</div>
		</>
	);
}
