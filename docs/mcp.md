# Connect an agent to MCP tools

Leadly can call tools on an existing Model Context Protocol (MCP) server. For example, a support agent can check order status while a second agent has no access to orders. Leadly acts as a client and supports **Streamable HTTP only**. It doesn't launch local stdio processes, host an MCP server, or turn arbitrary REST endpoints into tools.

## Configure the API Worker

Only deployment administrators configure servers. From `apps/api`, run the following command and paste the entire JSON array at the prompt, replacing the example URL and token.

```sh
bunx wrangler secret put MCP_SERVERS
```

```json
[{"id":"orders","name":"Order service","url":"https://mcp.example.com/mcp","headers":{"Authorization":"Bearer REPLACE_ME"},"timeoutMs":10000}]
```

| Field | Meaning |
|---|---|
| `id` | Unique, stable server ID matching `^[a-z0-9][a-z0-9_-]{0,23}$`. Grants refer to this ID. Never reuse it for a different service. |
| `name` | Display name in the dashboard. |
| `url` | Streamable HTTP endpoint reachable from the Worker. Use HTTPS in production. |
| `headers` | Optional map of HTTP header names to string values, including authentication. |
| `timeoutMs` | Optional timeout in milliseconds. Defaults to 10,000 and is clamped to 1,000–30,000. |

For local development, put the array on one line in the untracked `apps/api/.dev.vars` file.

```dotenv
MCP_SERVERS='[{"id":"orders","name":"Order service","url":"http://127.0.0.1:3000/mcp","headers":{"Authorization":"Bearer LOCAL_TOKEN"}}]'
```

Unset or empty means MCP is off and chat works as before. Invalid JSON disables discovery. Leadly skips invalid entries and logs configuration errors without secret values.

## Grant tools to an agent

1. Open the agent in the dashboard and go to **Settings → MCP tools**.
2. Review the names, descriptions and input schemas returned by `tools/list`.
3. Select only the tools this agent needs and save. Only workspace owners and admins can change grants.

For example, grant agent A only `lookup_order` and leave agent B unconfigured. A can look up an order but cannot create a ticket. B gets neither tool. Newly discovered tools also start disabled.

Leadly exposes granted tools that still appear in discovery. The model sees `mcp_<serverId>_<tool>`, for example `mcp_orders_lookup_order`. Characters outside `[a-zA-Z0-9_-]` become underscores and names are truncated to 64 characters. If names collide, Leadly skips the later tool. Keep names short and distinct.

## Security and failures

Leadly keeps endpoint URLs and headers in deployment secrets and excludes them from the model context, logs and API responses. Tool descriptions, schemas and results can reach the model. Use trusted servers and keep secrets out of those fields.

Before `tools/call`, Leadly checks the agent's grant and validates arguments against the discovered JSON Schema. Discovery can be cached for about a minute. Invalid arguments never reach the tool. If discovery fails, chat continues without that server's tools. Timeouts and upstream failures return tool errors so the agent can continue without claiming success. A timed-out write may already have completed.

**The upstream service must authorize access to each record.** A grant lets an agent invoke a tool. A valid order ID proves nothing about the visitor's identity. Scope server credentials narrowly and require independent proof of access before returning private data.

## Exposing an existing HTTP API through an MCP server

This standalone Bun example uses the [official TypeScript SDK v1](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/docs/server.md) in stateless mode. In a separate directory, install the dependencies and save the example as `server.ts`.

```sh
bun add @modelcontextprotocol/sdk@1 zod@4
```

Set three environment variables on the server. `MCP_TOKEN` is the raw token matching Leadly's bearer header. `API_ORIGIN` is the upstream origin without a trailing slash. `API_TOKEN` is a separate, scoped credential for the HTTP API. This example assumes a sandbox API returning JSON with a string `status` for orders and a string `id` for tickets.

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

const { MCP_TOKEN, API_ORIGIN, API_TOKEN } = Bun.env;
if (!MCP_TOKEN || !API_ORIGIN || !API_TOKEN) throw new Error("Missing server configuration");

async function request(path: string, field: string, ticket?: { subject: string; key: string }) {
  const headers = new Headers({ Authorization: `Bearer ${API_TOKEN}` });
  if (ticket) {
    headers.set("Content-Type", "application/json");
    headers.set("Idempotency-Key", ticket.key);
  }
  try {
    const response = await fetch(`${API_ORIGIN}${path}`, {
      method: ticket ? "POST" : "GET",
      headers,
      body: ticket ? JSON.stringify({ subject: ticket.subject }) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const data = z.record(z.string(), z.unknown()).parse(await response.json());
      const value = z.string().parse(data[field]);
      return { content: [{ type: "text" as const, text: JSON.stringify({ [field]: value }) }] };
    }
  } catch {
    // Keep upstream details out of tool results.
  }
  return { isError: true, content: [{ type: "text" as const, text: "Request failed" }] };
}

Bun.serve({
  hostname: "127.0.0.1",
  port: 3000,
  async fetch(req) {
    if (new URL(req.url).pathname !== "/mcp") return new Response(null, { status: 404 });
    if (req.headers.has("Origin")) return new Response(null, { status: 403 });
    if (req.headers.get("Authorization") !== `Bearer ${MCP_TOKEN}`) {
      return new Response(null, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
    }
    if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

    const server = new McpServer({ name: "orders", version: "1.0.0" });
    server.registerTool("lookup_order", {
      description: "Get the status of one order",
      inputSchema: { id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) },
    }, ({ id }) => request(`/orders/${id}`, "status"));
    server.registerTool("create_ticket", {
      description: "Open a ticket. Reuse the same key when retrying the same request.",
      inputSchema: { subject: z.string().trim().min(1).max(200), key: z.uuid() },
    }, (ticket) => request("/tickets", "id", ticket));

    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req);
    } finally {
      await server.close();
    }
  },
});
```

Run `bun server.ts` for local testing. For a deployed Worker, put the server behind HTTPS and update the secret to use its reachable endpoint.

Keep each tool tied to one operation, such as `GET /orders/:id` or `POST /tickets`. Before using real records, enforce visitor authorization upstream. Make ticket creation idempotent by storing the result against the caller and idempotency key in the API. Reuse that key on retries. Sending a header alone cannot prevent duplicate writes.
