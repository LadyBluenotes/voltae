import { DEFAULT_EMBEDDING_MODEL } from "./config.js";

type Pipeline = (
  task: string,
  model: string
) => Promise<(text: string, options?: Record<string, unknown>) => Promise<{ data: Float32Array }>>;

type TransformersModule = {
  pipeline: Pipeline;
};

let embedderPromise: ReturnType<Pipeline> | null = null;
let pipelinePromise: Promise<Pipeline> | null = null;

async function loadPipeline(): Promise<Pipeline> {
  if (!pipelinePromise) {
    pipelinePromise = import("@xenova/transformers")
      .then((module) => (module as TransformersModule).pipeline)
      .catch(() => {
        throw new Error(
          "Semantic search requires @xenova/transformers. Install it to enable embeddings."
        );
      });
  }
  return pipelinePromise;
}

export async function getEmbedder(
  model: string = DEFAULT_EMBEDDING_MODEL
): ReturnType<Pipeline> {
  if (!embedderPromise) {
    const pipeline = await loadPipeline();
    embedderPromise = pipeline("feature-extraction", model);
  }
  return embedderPromise;
}

export async function embedText(
  text: string,
  model?: string
): Promise<Float32Array> {
  const embedder = await getEmbedder(model);
  const output = await embedder(text, { pooling: "mean", normalize: true });
  return output.data;
}

export function vectorToBuffer(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function bufferToVector(buffer: Buffer): Float32Array {
  const sliced = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  );
  return new Float32Array(sliced);
}
