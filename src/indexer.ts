import fs from "fs/promises";
import FlexSearch from "flexsearch";
import {
  CACHE_DIR,
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDINGS_PATH,
  INDEX_PATH,
  META_PATH,
  SEARCH_INDEX_PATH,
} from "./config.js";
import { ensureDir, pathExists } from "./fs.js";
import { parseMarkdownFile, type Chunk } from "./parser.js";
import { getMarkdownFiles } from "./catalog.js";
import { embedText } from "./embeddings.js";
import { getSnapshotCommit } from "./snapshot.js";

type FlexSearchIndex = InstanceType<typeof FlexSearch.Index>;

export type IndexChunk = {
  id: number;
  path: string;
  heading: string;
  level: number;
  tags: string[];
  body: string;
  token_count: number;
  frontmatter_name?: string;
  frontmatter_description?: string;
};

export type IndexMeta = {
  snapshot_commit: string;
  indexed_at: string;
  embeddings: "true" | "false";
  embedding_model: string;
  chunk_count: string;
};

type CachedIndex = {
  index: FlexSearchIndex;
  chunks: IndexChunk[];
  chunkMap: Map<number, IndexChunk>;
};

const MAX_CHUNK_TOKENS = 1200;
type FlexIndexOptions = FlexSearch.IndexOptions<string, false>;

const DEFAULT_INDEX_OPTIONS: FlexIndexOptions = {
  tokenize: "forward",
  cache: 100,
  resolution: 9,
};

let cachedIndex: CachedIndex | null = null;

function parseTags(tags?: string[] | string): string[] {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags;
  return tags.split(" ").map((tag) => tag.trim()).filter(Boolean);
}

function chunkMatchesTag(chunk: IndexChunk, tag?: string): boolean {
  if (!tag) return true;
  const tags = parseTags(chunk.tags);
  return tags.includes(tag.toLowerCase());
}

function splitOversizedChunk(chunk: Chunk): Chunk[] {
  if (chunk.tokenCount <= MAX_CHUNK_TOKENS) return [chunk];

  const parts = chunk.body.split(/\n\s*\n/).filter(Boolean);
  const splitChunks: Chunk[] = [];
  let current: string[] = [];
  let currentTokens = 0;

  const flush = () => {
    if (!current.length) return;
    const body = current.join("\n\n").trim();
    splitChunks.push({
      ...chunk,
      body,
      tokenCount: Math.ceil(`${chunk.heading}\n${body}`.length / 4),
    });
    current = [];
    currentTokens = 0;
  };

  for (const part of parts) {
    const partTokens = Math.ceil(part.length / 4);
    if (currentTokens + partTokens > MAX_CHUNK_TOKENS && current.length) {
      flush();
    }
    current.push(part);
    currentTokens += partTokens;
  }

  flush();
  return splitChunks.length ? splitChunks : [chunk];
}

function createIndex(): FlexSearchIndex {
  return new FlexSearch.Index(DEFAULT_INDEX_OPTIONS);
}

function exportIndex(index: FlexSearchIndex): Record<string, unknown> {
  const exported: Record<string, unknown> = {};
  index.export((key, data) => {
    exported[key] = data;
  });
  return exported;
}

function importIndex(exported: Record<string, unknown>): FlexSearchIndex {
  const index = createIndex();
  for (const [key, data] of Object.entries(exported)) {
    index.import(key, data as string);
  }
  return index;
}

async function writeJson<T>(filePath: string, data: T): Promise<void> {
  await fs.writeFile(filePath, JSON.stringify(data, null, 2));
}

async function readJson<T>(filePath: string): Promise<T> {
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw) as T;
}

async function resetIndexFiles(): Promise<void> {
  const targets = [INDEX_PATH, SEARCH_INDEX_PATH, EMBEDDINGS_PATH, META_PATH];
  for (const target of targets) {
    if (await pathExists(target)) {
      await fs.unlink(target);
    }
  }
}

export async function buildIndex({
  withEmbeddings = false,
}: {
  withEmbeddings?: boolean;
} = {}): Promise<{ chunkCount: number; snapshotCommit: string | null }> {
  await ensureDir(CACHE_DIR);
  await resetIndexFiles();

  const files = await getMarkdownFiles();
  const chunks: IndexChunk[] = [];
  let idCounter = 1;

  for (const file of files) {
    const fileChunks = await parseMarkdownFile(file);
    for (const chunk of fileChunks) {
      const splitChunks = splitOversizedChunk(chunk);
      for (const splitChunk of splitChunks) {
        chunks.push({
          id: idCounter,
          path: splitChunk.filePath,
          heading: splitChunk.heading,
          level: splitChunk.level,
          tags: splitChunk.tags,
          body: splitChunk.body,
          token_count: splitChunk.tokenCount,
          frontmatter_name: splitChunk.frontmatterName,
          frontmatter_description: splitChunk.frontmatterDescription,
        });
        idCounter += 1;
      }
    }
  }

  const index = createIndex();
  for (const chunk of chunks) {
    const tagString = parseTags(chunk.tags).join(" ");
    const haystack = [
      chunk.frontmatter_name,
      chunk.frontmatter_description,
      chunk.heading,
      tagString,
      chunk.body,
      chunk.path,
    ]
      .filter(Boolean)
      .join("\n");
    index.add(chunk.id, haystack);
  }

  const exported = exportIndex(index);
  await writeJson(INDEX_PATH, { chunks });
  await writeJson(SEARCH_INDEX_PATH, exported);

  if (withEmbeddings) {
    const embeddings: Array<{ id: number; vector: number[] }> = [];
    for (const chunk of chunks) {
      const vector = await embedText(`${chunk.heading}\n${chunk.body}`);
      embeddings.push({ id: chunk.id, vector: Array.from(vector) });
    }
    await writeJson(EMBEDDINGS_PATH, embeddings);
  }

  const snapshotCommit = await getSnapshotCommit();
  const meta: IndexMeta = {
    snapshot_commit: snapshotCommit || "unknown",
    indexed_at: new Date().toISOString(),
    embeddings: withEmbeddings ? "true" : "false",
    embedding_model: DEFAULT_EMBEDDING_MODEL,
    chunk_count: `${chunks.length}`,
  };
  await writeJson(META_PATH, meta);

  cachedIndex = null;
  return { chunkCount: chunks.length, snapshotCommit };
}

async function loadIndex(): Promise<CachedIndex> {
  if (cachedIndex) return cachedIndex;
  if (!(await pathExists(INDEX_PATH)) || !(await pathExists(SEARCH_INDEX_PATH))) {
    throw new Error("Index not found. Run voltae reindex first.");
  }

  const [{ chunks }, exported] = await Promise.all([
    readJson<{ chunks: IndexChunk[] }>(INDEX_PATH),
    readJson<Record<string, unknown>>(SEARCH_INDEX_PATH),
  ]);
  const index = importIndex(exported);
  const chunkMap = new Map(chunks.map((chunk) => [chunk.id, chunk]));

  cachedIndex = { index, chunks, chunkMap };
  return cachedIndex;
}

export async function searchKeyword({
  query,
  limit,
  tag,
}: {
  query: string;
  limit: number;
  tag?: string;
}): Promise<Array<IndexChunk & { score: number }>> {
  const { index, chunkMap } = await loadIndex();
  const rawIds = index.search(query, limit * 4) as number[];
  const results: Array<IndexChunk & { score: number }> = [];
  for (let i = 0; i < rawIds.length; i += 1) {
    const chunk = chunkMap.get(rawIds[i]);
    if (!chunk || !chunkMatchesTag(chunk, tag)) continue;
    results.push({ ...chunk, score: i });
    if (results.length >= limit) break;
  }
  return results;
}

export async function searchSemantic({
  query,
  limit,
  tag,
}: {
  query: string;
  limit: number;
  tag?: string;
}): Promise<Array<IndexChunk & { score: number }>> {
  if (!(await pathExists(EMBEDDINGS_PATH))) {
    return [];
  }

  const [{ chunks }, embeddings] = await Promise.all([
    readJson<{ chunks: IndexChunk[] }>(INDEX_PATH),
    readJson<Array<{ id: number; vector: number[] }>>(EMBEDDINGS_PATH),
  ]);
  const chunkMap = new Map(chunks.map((chunk) => [chunk.id, chunk]));
  const queryVector = await embedText(query);
  const results: Array<IndexChunk & { score: number }> = [];

  for (const row of embeddings) {
    const chunk = chunkMap.get(row.id);
    if (!chunk || !chunkMatchesTag(chunk, tag)) continue;
    const vector = row.vector;
    let score = 0;
    for (let i = 0; i < vector.length; i += 1) {
      score += vector[i] * queryVector[i];
    }
    results.push({ ...chunk, score });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

export async function getChunkById(id: number): Promise<IndexChunk | null> {
  const { chunkMap } = await loadIndex();
  return chunkMap.get(id) || null;
}

export async function getMeta(): Promise<IndexMeta> {
  if (!(await pathExists(META_PATH))) {
    throw new Error("Meta not found. Run voltae reindex first.");
  }
  return readJson<IndexMeta>(META_PATH);
}
