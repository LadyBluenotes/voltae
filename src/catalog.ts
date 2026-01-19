import fs from "fs/promises";
import path from "path";
import { listMarkdownFiles, pathExists } from "./fs.js";
import { SNAPSHOT_DIR } from "./config.js";

const PLUGINS_DIR = "plugins";
const PLUGIN_SUBDIRS = ["skills", "agents", "commands"];

export async function getMarkdownFiles(): Promise<string[]> {
  const files: string[] = [];

  const pluginsPath = path.join(SNAPSHOT_DIR, PLUGINS_DIR);
  if (await pathExists(pluginsPath)) {
    const plugins = await fs.readdir(pluginsPath, { withFileTypes: true });
    for (const plugin of plugins) {
      if (!plugin.isDirectory()) continue;
      for (const subdir of PLUGIN_SUBDIRS) {
        const target = path.join(pluginsPath, plugin.name, subdir);
        if (await pathExists(target)) {
          files.push(...(await listMarkdownFiles(target)));
        }
      }
    }
  }

  return files;
}
