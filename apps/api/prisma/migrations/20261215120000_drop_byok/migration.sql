-- LLM keys now come only from the OPENROUTER_API_KEY deployment secret, so
-- the per-org encrypted credential store goes away.

-- DropTable
DROP TABLE IF EXISTS "agent_llm_override";
DROP TABLE IF EXISTS "org_llm_credential";

-- Every migration re-asserts the HNSW index Prisma can't express (see
-- AGENTS.md).
CREATE INDEX IF NOT EXISTS "kb_chunk_embedding_hnsw_idx" ON "kb_chunk"
  USING hnsw ("embedding" vector_cosine_ops);
