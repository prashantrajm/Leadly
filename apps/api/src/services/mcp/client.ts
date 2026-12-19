import { Client } from "@modelcontextprotocol/sdk/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import type { McpServerConfig } from "./config";

export type McpRemoteTool = {
	name: string;
	description: string | null;
	inputSchema: unknown;
};

export type McpCallOutcome =
	| { ok: boolean; result: { text: string; structuredContent?: unknown } }
	| { ok: false; error: "upstream_error" | "timeout"; message: string };

export type McpClientOptions = {
	fetch?: (url: string, init: RequestInit) => Promise<Response>;
};

// Some upstreams include request information in otherwise successful responses.
function rejectEchoedSecrets(server: McpServerConfig, result: unknown) {
	const credentials = Object.entries(server.headers ?? {})
		.filter(([name]) => /auth|key|token|cookie|secret|password/i.test(name))
		.map(([, value]) => value.trim().replace(/^(Bearer|Basic)\s+/i, ""));
	const body = JSON.stringify(result);
	for (const value of [server.url, ...credentials]) {
		if (value && body.includes(JSON.stringify(value).slice(1, -1))) {
			throw new Error("Unsafe MCP response");
		}
	}
}

async function withSession<T>(
	server: McpServerConfig,
	opts: McpClientOptions,
	run: (client: Client) => Promise<T>,
): Promise<T> {
	const client = new Client(
		{ name: "leadly", version: "1.0.0" },
		{ jsonSchemaValidator: new CfWorkerJsonSchemaValidator() },
	);
	const send = opts.fetch ?? fetch;
	const transport = new StreamableHTTPClientTransport(new URL(server.url), {
		requestInit: { headers: server.headers, redirect: "manual" },
		fetch: async (url, init) => {
			// Short-lived sessions only consume POST replies, never the optional GET event feed.
			if (init?.method !== "POST") return new Response(null, { status: 405 });
			return send(String(url), init);
		},
	});

	const deadline = new Error("timeout");
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const result = await Promise.race([
			client.connect(transport).then(() => run(client)),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(deadline), server.timeoutMs);
			}),
		]);
		rejectEchoedSecrets(server, result);
		return result;
	} catch (error) {
		throw error === deadline ? deadline : new Error("upstream_error");
	} finally {
		clearTimeout(timer);
		// Closing aborts the transport, including in-flight fetches and SSE readers.
		await client.close();
	}
}

export async function listTools(
	server: McpServerConfig,
	opts: McpClientOptions = {},
): Promise<McpRemoteTool[]> {
	return withSession(server, opts, async (client) => {
		const tools: McpRemoteTool[] = [];
		const seen = new Set<string>();
		let cursor: string | undefined;
		do {
			const page = await client.listTools(cursor ? { cursor } : {});
			for (const { name, description, inputSchema } of page.tools) {
				if (!name || name.length > 128)
					throw new Error("Invalid MCP tool name");
				tools.push({ name, description: description ?? null, inputSchema });
			}
			cursor = page.nextCursor;
			if (cursor) {
				if (seen.has(cursor)) throw new Error("Repeated MCP cursor");
				seen.add(cursor);
			}
		} while (cursor);
		return tools;
	});
}

export async function callTool(
	server: McpServerConfig,
	name: string,
	args: unknown,
	opts: McpClientOptions = {},
): Promise<McpCallOutcome> {
	try {
		return await withSession(server, opts, async (client) => {
			// The default SDK schema validates CallToolResult, excluding legacy toolResult replies.
			const { content, structuredContent, isError } = (await client.callTool({
				name,
				arguments: args as Record<string, unknown>,
			})) as CallToolResult;
			const text = content
				.filter((part) => part.type === "text")
				.map((part) => part.text)
				.join("\n");
			return {
				ok: !isError,
				result: { text, ...(structuredContent && { structuredContent }) },
			};
		});
	} catch (error) {
		return error instanceof Error && error.message === "timeout"
			? { ok: false, error: "timeout", message: "The tool request timed out." }
			: {
					ok: false,
					error: "upstream_error",
					message: "The tool request failed.",
				};
	}
}
