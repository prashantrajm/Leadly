ALTER TABLE "agent"
  ALTER COLUMN "defaultProvider" DROP DEFAULT,
  ALTER COLUMN "defaultProvider" TYPE TEXT USING "defaultProvider"::text,
  ALTER COLUMN "defaultProvider" SET DEFAULT 'openrouter';

DROP TYPE "LlmProvider";

DROP INDEX IF EXISTS "kb_chunk_embedding_hnsw_idx";
CREATE INDEX IF NOT EXISTS "kb_chunk_embedding_hnsw_idx" ON "kb_chunk"
  USING hnsw ("embedding" vector_cosine_ops);
