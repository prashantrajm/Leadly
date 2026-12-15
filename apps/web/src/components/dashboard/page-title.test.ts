import { describe, expect, it } from "vitest";
import { titleFor } from "./page-title";

const names: Record<string, string> = { a1: "Suri" };
const agentName = (id: string) => names[id];

describe("titleFor", () => {
	it.each([
		["/", ["Overview"]],
		["/inbox", ["Inbox"]],
		["/inbox/c1", ["Inbox", "Conversation"]],
		["/leads", ["Leads"]],
		["/visitors", ["Visitors"]],
		["/analytics", ["Analytics"]],
		["/agents", ["Agents"]],
		["/settings", ["Settings"]],
		["/settings/profile", ["Settings", "Profile"]],
		["/agents/a1", ["Suri"]],
		["/agents/a1/install", ["Suri", "Install"]],
		[
			"/agents/a1/knowledge/new",
			["Suri", "Knowledge", "New article"],
		],
		["/agents/a1/knowledge/art1", ["Suri", "Knowledge", "Article"]],
		["/agents/unknown/playground", ["Agent", "Playground"]],
	])("%s → %j", (pathname, expected) => {
		expect(titleFor(pathname, agentName)).toEqual(expected);
	});
});
