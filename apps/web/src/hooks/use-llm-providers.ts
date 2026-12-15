import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function useLlmProviders() {
	return useQuery({
		queryKey: ["llm", "providers"],
		queryFn: api.llm.providers,
		staleTime: 60_000,
	});
}
