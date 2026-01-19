import fs from "fs/promises";
import path from "path";
import matter from "gray-matter";
import { SNAPSHOT_DIR } from "./config.js";

export type SkillFrontmatter = {
  name?: string;
  description?: string;
  tags?: string[] | string;
};

export type Chunk = {
  filePath: string;
  heading: string;
  level: number;
  tags: string[];
  body: string;
  tokenCount: number;
  frontmatterName?: string;
  frontmatterDescription?: string;
};

const HEADING_REGEX = /^(#{1,6})\s+(.*)$/;
const TAG_SPLIT_REGEX = /[^a-z0-9-]+/g;

function normalizeTag(tag: string): string {
  return tag
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-/g, "")
    .replace(/-$/g, "");
}

function uniqueTags(tags: string[]): string[] {
  return [...new Set(tags.filter(Boolean))];
}

function extractFrontmatterTags(data: SkillFrontmatter): string[] {
  const value = data?.tags;
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map((tag) => normalizeTag(String(tag)));
  }
  return value
    .split(/[,\n]/)
    .map((tag) => normalizeTag(tag))
    .filter(Boolean);
}

function extractPathTags(filePath: string): string[] {
  const relative = path.relative(SNAPSHOT_DIR, filePath);
  const parts = relative.split(path.sep);
  const tags: string[] = [];

  for (const part of parts) {
    const name = part.replace(/\.md$/i, "");
    const tag = normalizeTag(name);
    if (tag) tags.push(tag);
  }

  return tags;
}

function extractHeadingKeywords(heading: string): string[] {
  return heading
    .toLowerCase()
    .split(TAG_SPLIT_REGEX)
    .filter((word) => word.length > 3)
    .slice(0, 4);
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export async function parseMarkdownFile(filePath: string): Promise<Chunk[]> {
  const raw = await fs.readFile(filePath, "utf8");
  const parsed = matter(raw);
  const frontmatter = parsed.data as SkillFrontmatter;

  const baseTags = uniqueTags([
    ...extractFrontmatterTags(frontmatter),
    ...extractPathTags(filePath),
  ]);

  const content = parsed.content.replace(/\r\n/g, "\n");
  const lines = content.split("\n");

  const chunks: Chunk[] = [];
  let current: { heading: string | null; level: number; body: string[] } = {
    heading: null,
    level: 1,
    body: [],
  };

  const pushCurrent = () => {
    const body = current.body.join("\n").trim();
    const heading = current.heading || path.basename(filePath, ".md");
    if (!body) return;
    const headingTags = extractHeadingKeywords(heading);
    const tags = uniqueTags([...baseTags, ...headingTags]);
    chunks.push({
      filePath,
      heading,
      level: current.level,
      tags,
      body,
      tokenCount: estimateTokens(`${heading}\n${body}`),
      frontmatterName: frontmatter.name?.trim(),
      frontmatterDescription: frontmatter.description?.trim(),
    });
  };

  for (const line of lines) {
    const match = line.match(HEADING_REGEX);
    if (match) {
      pushCurrent();
      current = {
        heading: match[2].trim(),
        level: match[1].length,
        body: [],
      };
    } else {
      current.body.push(line);
    }
  }

  pushCurrent();

  if (chunks.length === 0 && content.trim()) {
    const heading = path.basename(filePath, ".md");
    chunks.push({
      filePath,
      heading,
      level: 1,
      tags: baseTags,
      body: content.trim(),
      tokenCount: estimateTokens(`${heading}\n${content.trim()}`),
      frontmatterName: frontmatter.name?.trim(),
      frontmatterDescription: frontmatter.description?.trim(),
    });
  }

  return chunks;
}
