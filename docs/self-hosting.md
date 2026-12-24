# Self-hosting Leadly

Each deployment of Leadly runs one workspace for one organization. You bring your own Cloudflare account, Postgres database and LLM provider keys; there is no paid tier and nothing phones home.

## What you need

- A [Cloudflare](https://dash.cloudflare.com) account (Workers, Durable Objects, Workflows, KV, R2)
- A Postgres database with the `vector` extension, reachable through a Prisma Accelerate URL (Prisma Postgres works; see [prisma-postgress-in-cloudflare.md](prisma-postgress-in-cloudflare.md))
- At least one API key from [OpenRouter](https://openrouter.ai/keys), [OpenAI](https://platform.openai.com/api-keys) or [Anthropic](https://console.anthropic.com/settings/keys). For knowledge-base search, include OpenRouter or OpenAI.
- [Bun](https://bun.sh) on the machine you deploy from

## 1. Create the Cloudflare resources

```bash
bun install
cd apps/api
bunx wrangler kv namespace create WIDGET_CACHE
bunx wrangler r2 bucket create <your-bucket-name>
```

Put the KV namespace `id` and the bucket name into `apps/api/wrangler.jsonc` (`kv_namespaces[0].id`, `r2_buckets[0].bucket_name`).

## 2. Configure the API

Secrets (`bunx wrangler secret put <NAME>` from `apps/api`):

| Name | Value |
|---|---|
| `DATABASE_URL` | Your Prisma Accelerate URL |
| `BETTER_AUTH_SECRET` | A long random string (`openssl rand -base64 32`). Also signs widget tokens. |
| `OPENROUTER_API_KEY` | OpenRouter chat, summaries and embeddings |
| `OPENAI_API_KEY` | OpenAI chat, summaries and embeddings |
| `ANTHROPIC_API_KEY` | Anthropic chat and summaries only |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional, for Google sign-in |
| `MCP_SERVERS` | Optional JSON array of Streamable HTTP servers and credentials. See [MCP setup and tool grants](./mcp.md). |
| `LANGCHAIN_API_KEY` | Optional, for LangSmith tracing |

**Set at least one provider secret.** For example, run `bunx wrangler secret put OPENAI_API_KEY` and paste the key at the prompt. For local development, copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars` and leave unused keys blank. If all keys are missing or blank, the first request that builds the LLM registry fails with `No LLM provider configured`. Keys belong only in deployment secrets, never in the database, dashboard or API responses.

**Knowledge-base embeddings are deployment-wide**, independent of each agent's chat provider. Leadly uses OpenRouter when its key is set, otherwise direct OpenAI. This is a configuration choice, not a retry on provider errors. Both routes use `text-embedding-3-small` (`openai/text-embedding-3-small` on OpenRouter) at **1536 dimensions** to match the pgvector column and index. With only Anthropic configured, chat and summaries work but KB indexing and semantic search are unavailable. Add either embedding provider to use the KB with Anthropic chat.

To extend the catalog, see [Adding a provider](adding-a-provider.md).

Plain variables (Cloudflare dashboard → the `leadly-api` Worker → Settings → Variables; they survive deploys):

| Name | Value |
|---|---|
| `LEADLY_ADMIN_EMAIL` | Your email. The only address that can sign up without an invitation; it becomes the workspace owner. |
| `LEADLY_ORG_NAME` | Your workspace name, e.g. `Acme`. Used when the workspace is first created. |
| `BETTER_AUTH_URL` | The API's public URL, e.g. `https://leadly-api.<you>.workers.dev` |
| `CORS_ORIGIN` | The dashboard's public URL, e.g. `https://leadly-web.<you>.workers.dev` |

## 3. Migrate the database and deploy the API

```bash
cd apps/api
DATABASE_URL="<your url>" bunx prisma migrate deploy
bunx wrangler deploy --minify
```

## 4. Build and deploy the dashboard

```bash
cd apps/web
VITE_API_URL="https://<your-api-host>/api" \
VITE_WIDGET_LOADER_URL="https://<your-dashboard-host>/loader.js" \
bun run build
bunx wrangler deploy
```

The sign-in page shows "Continue with Google" automatically when the API has `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set.

`apps/site` is Leadly's own landing page. You don't need to deploy it.

## 5. Claim your workspace

Open the dashboard and **sign up with `LEADLY_ADMIN_EMAIL` right away**. Until that account exists, anyone who knows the address could claim it, because Leadly doesn't send verification emails yet.

Signing up creates the workspace and makes you its owner. From **Settings → Members** you can invite teammates; they sign up with the invited email and accept the link. Nobody else can create an account.

## 6. Add an agent and embed it

Create an agent, add knowledge-base articles, and copy the snippet from the agent's **Install** page onto your site.

## Updating

Pull the latest `main`, then repeat steps 3 and 4. Migrations are additive unless the release notes say otherwise.
