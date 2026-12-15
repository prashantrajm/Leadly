import { describe, expect, it } from "vitest";
import { postAuthPath } from "./dashboard-entry";

describe("postAuthPath", () => {
	it.each([
		["/acme/inbox", "/acme/inbox"],
		["/dashboard/leads?agent=a1", "/dashboard/leads?agent=a1"],
		[undefined, "/"],
		["", "/"],
		["acme/inbox", "/"],
		["//evil.com", "/"],
		["/\\evil.com", "/"],
		["https://evil.com", "/"],
		["/auth", "/"],
		[42, "/"],
	])("%j → %s", (input, expected) => {
		expect(postAuthPath(input)).toBe(expected);
	});
});
