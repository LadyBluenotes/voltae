import fs from "fs/promises";
import { Command } from "commander";
import path from "path";
import { DEFAULT_SEARCH_LIMIT, SNAPSHOT_DIR } from "./config.js";
import { updateSnapshot } from "./snapshot.js";
import {
  buildIndex,
  getChunkById,
  getMeta,
  searchKeyword,
  searchSemantic,
  type IndexChunk,
} from "./indexer.js";

function relativePath(filePath: string): string {
  try {
    return path.relative(SNAPSHOT_DIR, filePath) || filePath;
  } catch {
    return filePath;
  }
}

function excerpt(text: string, length = 160): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > length
    ? `${compact.slice(0, length)}...`
    : compact;
}

function parseNumber(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function normalizeKeywordScore(score: number): number {
  return 1 / (1 + Math.max(score, 0));
}

function mergeResults(
  keywordResults: Array<IndexChunk & { score: number }>,
  semanticResults: Array<IndexChunk & { score: number }>
): Array<IndexChunk & { combinedScore: number } & { score?: number }> {
  const map = new Map<number, IndexChunk & { combinedScore: number } & { score?: number }>();

  for (const result of keywordResults) {
    map.set(result.id, {
      ...result,
      combinedScore: normalizeKeywordScore(result.score),
    });
  }

  for (const result of semanticResults) {
    const existing = map.get(result.id);
    if (!existing || result.score > existing.combinedScore) {
      map.set(result.id, { ...result, combinedScore: result.score });
    }
  }

  return [...map.values()].sort(
    (a, b) => b.combinedScore - a.combinedScore
  );
}

function renderSearchResults(
  results: Array<IndexChunk & { score: number }>,
  { json }: { json: boolean }
): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    return;
  }

  if (results.length === 0) {
    process.stdout.write("No results found.\n");
    return;
  }

  results.forEach((result, index) => {
    const tags = Array.isArray(result.tags) ? result.tags.join(", ") : "";
    const title = result.frontmatter_name?.trim() || result.heading;
    const summary = result.frontmatter_description?.trim();
    const type = getResultType(result.path);
    const lines = [
      `${index + 1}. ${title}`,
      `   path: ${relativePath(result.path)}`,
      `   type: ${type}`,
    ];
    if (result.frontmatter_name && result.heading !== result.frontmatter_name) {
      lines.push(`   section: ${result.heading}`);
    }
    if (tags) {
      lines.push(`   tags: ${tags}`);
    }
    if (summary) {
      lines.push(`   summary: ${summary}`);
    }
    lines.push(`   excerpt: ${excerpt(result.body)}`);
    process.stdout.write(`${lines.join("\n")}\n\n`);
  });
}

type FileResult = {
  path: string;
  title: string;
  type: ResultType;
  section?: string;
  summary?: string;
  excerpt: string;
  tags: string[];
};

type ResultType = "agent" | "skill" | "command" | "doc";

function buildGithubUrl(pathname: string, commit: string | null): string | null {
  if (!commit) return null;
  const relative = relativePath(pathname).replace(/\\/g, "/");
  return `https://github.com/wshobson/agents/blob/${commit}/${relative}?plain=1`;
}

function getResultType(pathname: string): ResultType {
  const normalized = relativePath(pathname).replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.includes("agents")) return "agent";
  if (parts.includes("skills")) return "skill";
  if (parts.includes("commands")) return "command";
  if (parts.includes("docs")) return "doc";
  return "doc";
}

function resolveTypeFilter(options: {
  agent?: boolean;
  skill?: boolean;
  command?: boolean;
  doc?: boolean;
  type?: string;
}): ResultType[] | null {
  if (options.type) {
    const value = options.type.toLowerCase();
    if (
      value === "agent" ||
      value === "skill" ||
      value === "command" ||
      value === "doc"
    ) {
      return [value];
    }
    return null;
  }

  const types: ResultType[] = [];
  if (options.agent) {
    types.push("agent");
  }
  if (options.skill) {
    types.push("skill");
  }
  if (options.command) {
    types.push("command");
  }
  if (options.doc) {
    types.push("doc");
  }

  return types.length ? Array.from(new Set(types)) : null;
}

function collapseToFiles(
  results: IndexChunk[],
  limit: number,
  allowedTypes: ResultType[] | null
): FileResult[] {
  const seen = new Map<string, FileResult>();
  for (const result of results) {
    const type = getResultType(result.path);
    if (allowedTypes && !allowedTypes.includes(type)) continue;
    if (seen.has(result.path)) continue;
    const title = result.frontmatter_name?.trim() || result.heading;
    const summary = result.frontmatter_description?.trim();
    const section =
      result.frontmatter_name && result.heading !== result.frontmatter_name
        ? result.heading
        : undefined;
    const tags = Array.isArray(result.tags) ? result.tags : [];
    seen.set(result.path, {
      path: result.path,
      title,
      type,
      section,
      summary,
      excerpt: excerpt(result.body),
      tags,
    });
    if (seen.size >= limit) break;
  }
  return [...seen.values()];
}

function renderFileResults(
  results: FileResult[],
  { json, commit }: { json: boolean; commit: string | null }
): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    return;
  }

  if (results.length === 0) {
    process.stdout.write("No results found.\n");
    return;
  }

  results.forEach((result, index) => {
    const tags = result.tags.length ? result.tags.join(", ") : "";
    const lines = [
      `${index + 1}. ${result.title}`,
      `   path: ${relativePath(result.path)}`,
      `   type: ${result.type}`,
    ];
    const link = buildGithubUrl(result.path, commit);
    if (link) {
      lines.push(`   link: ${link}`);
    }
    if (result.section) {
      lines.push(`   section: ${result.section}`);
    }
    if (tags) {
      lines.push(`   tags: ${tags}`);
    }
    if (result.summary) {
      lines.push(`   summary: ${result.summary}`);
    }
    lines.push(`   excerpt: ${result.excerpt}`);
    process.stdout.write(`${lines.join("\n")}\n\n`);
  });
}

function renderInject(
  prompt: string,
  results: FileResult[],
  commit: string | null
): void {
  process.stdout.write("[Voltae Suggestions]\n");
  if (results.length === 0) {
    process.stdout.write("No suggestions found.\n\n");
  } else {
    results.forEach((result, index) => {
      const link = buildGithubUrl(result.path, commit);
      process.stdout.write(`${index + 1}. ${result.title}\n`);
      process.stdout.write(`path: ${relativePath(result.path)}\n`);
      if (link) {
        process.stdout.write(`link: ${link}\n`);
      }
      if (result.summary) {
        process.stdout.write(`summary: ${result.summary}\n`);
      }
      process.stdout.write(`excerpt: ${result.excerpt}\n\n`);
    });
  }
  process.stdout.write(`Task: ${prompt}\n`);
}

export function createCli(): Command {
  const program = new Command();
  program
    .name("voltae")
    .description("Index and suggest agent rules and skills")
    .version("0.1.0");

  program
    .command("update")
    .description("Update snapshot of agents repo")
    .option("--commit <hash>", "Pin snapshot to commit hash")
    .action(async (options: { commit?: string }) => {
      const commit = await updateSnapshot({ commit: options.commit });
      process.stdout.write(`Snapshot at ${commit}.\n`);
    });

  program
    .command("reindex")
    .description("Rebuild the local search index")
    .option("--semantic", "Include embeddings for semantic search", false)
    .action(async (options: { semantic?: boolean }) => {
      const result = await buildIndex({ withEmbeddings: options.semantic });
      process.stdout.write(
        `Indexed ${result.chunkCount} chunks (commit ${result.snapshotCommit}).\n`
      );
    });

  program
    .command("search")
    .description("Search indexed rules and skills")
    .argument("<query>", "Search query")
    .option("--semantic", "Use semantic search", false)
    .option("--tag <tag>", "Filter by tag")
    .option("--type <type>", "Filter by type: agent|skill|command|doc")
    .option("--agent", "Filter to agents", false)
    .option("--skill", "Filter to skills", false)
    .option("--command", "Filter to commands", false)
    .option("--doc", "Filter to docs", false)
    .option("--chunks", "Show matching chunks instead of pages", false)
    .option("--limit <limit>", "Limit results", `${DEFAULT_SEARCH_LIMIT}`)
    .option("--json", "Output results as JSON", false)
    .action(async (query: string, options: { semantic?: boolean; tag?: string; chunks?: boolean; limit: string; json?: boolean; type?: string; agent?: boolean; skill?: boolean; command?: boolean; doc?: boolean }) => {
      try {
        const limit = parseNumber(options.limit, DEFAULT_SEARCH_LIMIT);
        const tag = options.tag?.toLowerCase();
        const allowedTypes = resolveTypeFilter(options);
        const results = options.semantic
          ? await searchSemantic({ query, limit, tag })
          : await searchKeyword({ query, limit, tag });
        if (options.chunks) {
          const filtered = allowedTypes
            ? results.filter((item) => allowedTypes.includes(getResultType(item.path)))
            : results;
          renderSearchResults(filtered, { json: Boolean(options.json) });
          return;
        }
        const meta = await getMeta();
        const files = collapseToFiles(results, limit, allowedTypes);
        renderFileResults(files, { json: Boolean(options.json), commit: meta.snapshot_commit });
      } catch (error) {
        process.stderr.write(
          `Search failed: ${(error as Error).message || "index missing"}.\n`
        );
      }
    });

  program
    .command("suggest")
    .description("Suggest the best matching page for a prompt")
    .argument("<prompt>", "Prompt to match")
    .option("--semantic", "Include semantic search", false)
    .option("--tag <tag>", "Filter by tag")
    .option("--limit <limit>", "Max suggestions", "1")
    .option("--json", "Output suggestions as JSON", false)
    .action(async (prompt: string, options: { semantic?: boolean; tag?: string; limit: string; json?: boolean }) => {
      try {
        const limit = parseNumber(options.limit, 1);
        const tag = options.tag?.toLowerCase();

        const keywordResults = await searchKeyword({
          query: prompt,
          limit: Math.max(limit * 2, DEFAULT_SEARCH_LIMIT),
          tag,
        });

        const semanticResults = options.semantic
          ? await searchSemantic({
              query: prompt,
              limit: Math.max(limit * 2, DEFAULT_SEARCH_LIMIT),
              tag,
            })
          : [];

        const combined = mergeResults(keywordResults, semanticResults);
        const files = collapseToFiles(combined, limit, null);
        const meta = await getMeta();
        renderFileResults(files, {
          json: Boolean(options.json),
          commit: meta.snapshot_commit,
        });
      } catch (error) {
        process.stderr.write(
          `Suggest failed: ${(error as Error).message || "index missing"}.\n`
        );
      }
    });

  program
    .command("inject")
    .description("Build a prompt block with suggested rules/skills")
    .argument("<prompt>", "Prompt to match")
    .option("--semantic", "Include semantic search", false)
    .option("--tag <tag>", "Filter by tag")
    .option("--limit <limit>", "Max suggestions", "1")
    .action(async (prompt: string, options: { semantic?: boolean; tag?: string; limit: string }) => {
      try {
        const limit = parseNumber(options.limit, 1);
        const tag = options.tag?.toLowerCase();

        const keywordResults = await searchKeyword({
          query: prompt,
          limit: Math.max(limit * 2, DEFAULT_SEARCH_LIMIT),
          tag,
        });

        const semanticResults = options.semantic
          ? await searchSemantic({
              query: prompt,
              limit: Math.max(limit * 2, DEFAULT_SEARCH_LIMIT),
              tag,
            })
          : [];

        const combined = mergeResults(keywordResults, semanticResults);
        const files = collapseToFiles(combined, limit, null);
        const meta = await getMeta();
        renderInject(prompt, files, meta.snapshot_commit);
      } catch (error) {
        process.stderr.write(
          `Inject failed: ${(error as Error).message || "index missing"}.\n`
        );
      }
    });

  program
    .command("show")
    .description("Show a full page by id or path")
    .argument("<idOrPath>", "Chunk id or file path")
    .option("--json", "Output as JSON", false)
    .action(async (idOrPath: string, options: { json?: boolean }) => {
      try {
        const asNumber = Number.parseInt(idOrPath, 10);
        const chunk = Number.isNaN(asNumber) ? null : await getChunkById(asNumber);
        const targetPath = chunk
          ? chunk.path
          : path.isAbsolute(idOrPath)
            ? idOrPath
            : path.join(SNAPSHOT_DIR, idOrPath);

        if (options.json) {
          process.stdout.write(
            `${JSON.stringify({ path: relativePath(targetPath) }, null, 2)}\n`
          );
          return;
        }

        const content = await fs.readFile(targetPath, "utf8");
        const meta = await getMeta();
        const link = buildGithubUrl(targetPath, meta.snapshot_commit || null);
        if (link) {
          process.stdout.write(`link: ${link}\n\n`);
        }
        process.stdout.write(`${content.trim()}\n`);
      } catch (error) {
        process.stderr.write(
          `Show failed: ${(error as Error).message || "index missing"}.\n`
        );
      }
    });

  program
    .command("status")
    .description("Show index metadata")
    .option("--json", "Output as JSON", false)
    .action(async (options: { json?: boolean }) => {
      try {
        const meta = await getMeta();
        if (options.json) {
          process.stdout.write(`${JSON.stringify(meta, null, 2)}\n`);
          return;
        }
        process.stdout.write(
          `Snapshot: ${meta.snapshot_commit || "unknown"}\n` +
            `Indexed: ${meta.indexed_at || "unknown"}\n` +
            `Embeddings: ${meta.embeddings || "false"}\n`
        );
      } catch (error) {
        process.stderr.write(
          `Status failed: ${(error as Error).message || "index missing"}.\n`
        );
      }
    });

  return program;
}
