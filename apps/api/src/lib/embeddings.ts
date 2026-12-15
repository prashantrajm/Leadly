// Output dimension is 1536, matching the kb_chunk.embedding column declared
// in domain.prisma and the HNSW index built on it. Changing the model
// requires a column-shape change + reindex.

import { embed, embedMany } from "ai";
import { openRouter, type ProviderEnv } from "../services/llm/providers";
import { createRegistry } from "../services/llm/registry";

export const EMBEDDING_MODEL_ID = openRouter.embeddings.model;
export const EMBEDDING_DIM = openRouter.embeddings.dimensions;

export type EmbeddingsClient = {
	embedOne: (text: string) => Promise<number[]>;
	embedBatch: (texts: string[]) => Promise<number[][]>;
};

export function makeEmbeddingsClient(env: ProviderEnv): EmbeddingsClient {
	const model = createRegistry(env).embeddingModel(
		`${openRouter.id}:${EMBEDDING_MODEL_ID}`,
	);

	return {
		embedOne: async (text) => {
			const { embedding } = await embed({ model, value: text });
			assertDim(embedding);
			return embedding;
		},
		embedBatch: async (texts) => {
			if (texts.length === 0) return [];
			const { embeddings } = await embedMany({ model, values: texts });
			for (const e of embeddings) assertDim(e);
			return embeddings;
		},
	};
}

function assertDim(v: number[]) {
	if (v.length !== EMBEDDING_DIM) {
		throw new Error(
			`Embedding dimension mismatch: got ${v.length}, expected ${EMBEDDING_DIM}. ` +
				`Check EMBEDDING_MODEL_ID matches the kb_chunk.embedding column shape.`,
		);
	}
}
