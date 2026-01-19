import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export async function git(
  args: string[],
  options: Parameters<typeof execFileAsync>[2] = {}
): Promise<string> {
  const { stdout } = await execFileAsync("git", args, options);
  const output = typeof stdout === "string" ? stdout : stdout.toString("utf8");
  return output.trim();
}
