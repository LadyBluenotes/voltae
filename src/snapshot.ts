import { CACHE_DIR, REMOTE_URL, SNAPSHOT_DIR } from "./config.js";
import { ensureDir, pathExists } from "./fs.js";
import { git } from "./git.js";

export async function updateSnapshot({ commit }: { commit?: string } = {}): Promise<string> {
  await ensureDir(CACHE_DIR);

  const hasSnapshot = await pathExists(SNAPSHOT_DIR);
  if (!hasSnapshot) {
    await git(["clone", "--depth", "1", REMOTE_URL, SNAPSHOT_DIR]);
  } else {
    await git(["-C", SNAPSHOT_DIR, "fetch", "--all", "--tags", "--prune"]);
  }

  if (commit) {
    await git(["-C", SNAPSHOT_DIR, "checkout", commit]);
  } else if (hasSnapshot) {
    try {
      await git(["-C", SNAPSHOT_DIR, "pull", "--ff-only"]);
    } catch {
      // Ignore if detached or no upstream configured.
    }
  }

  return await git(["-C", SNAPSHOT_DIR, "rev-parse", "HEAD"]);
}

export async function getSnapshotCommit(): Promise<string | null> {
  try {
    return await git(["-C", SNAPSHOT_DIR, "rev-parse", "HEAD"]);
  } catch {
    return null;
  }
}
