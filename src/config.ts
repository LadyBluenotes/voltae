import os from "os";
import path from "path";

export const DEFAULT_CACHE_DIR = path.join(os.homedir(), ".cache", "agents");
export const CACHE_DIR = process.env.VOLTAE_CACHE_DIR || DEFAULT_CACHE_DIR;
export const SNAPSHOT_DIR =
  process.env.AGENTS_SNAPSHOT_DIR || path.join(CACHE_DIR, "snapshot");
export const INDEX_PATH = path.join(CACHE_DIR, "index.json");
export const SEARCH_INDEX_PATH = path.join(CACHE_DIR, "search-index.json");
export const EMBEDDINGS_PATH = path.join(CACHE_DIR, "embeddings.json");
export const META_PATH = path.join(CACHE_DIR, "meta.json");
export const REMOTE_URL = "https://github.com/wshobson/agents";

export const DEFAULT_TOKEN_CAP = 1500;
export const DEFAULT_SUGGEST_LIMIT = 3;
export const DEFAULT_SEARCH_LIMIT = 8;
export const DEFAULT_EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";
