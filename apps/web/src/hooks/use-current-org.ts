import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const orgsQueryOptions = {
	queryKey: ["orgs"],
	queryFn: () => api.orgs.list(),
	staleTime: 30_000,
};

// A deployment runs one workspace. currentOrg is null until the signed-in
// user has joined it.
export function useCurrentOrg() {
	const orgsQuery = useQuery(orgsQueryOptions);
	return {
		currentOrg: orgsQuery.data?.[0] ?? null,
		isLoading: orgsQuery.isLoading,
		isError: orgsQuery.isError,
		error: orgsQuery.error,
	};
}

// App links: orgPath("/inbox") → "/inbox", orgPath() → "/".
export function useOrgPath() {
	return (path = "") => path || "/";
}
