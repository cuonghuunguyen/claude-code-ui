// The plugins that ship with claude-ui (the repository's `plugins/`): where they are and what their skills say.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of plugin `name`: the bundled dist copy, else the source checkout; undefined when neither exists. */
export function pluginDir(name: string, base = import.meta.url): string | undefined {
  for (const u of [new URL(`./plugins/${name}`, base), new URL(`../../../plugins/${name}`, base)]) if (existsSync(fileURLToPath(u))) return fileURLToPath(u);
  return undefined;
}

/** A plugin skill's description and body (CRLF safe); undefined when `dir` is none or has no readable skill with a description. */
export function skillText(dir: string | undefined, skill: string): { description: string; body: string } | undefined {
  if (!dir) return undefined;
  try {
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(join(dir, "skills", skill, "SKILL.md"), "utf8").replace(/\r\n/g, "\n"));
    const description = m && /^description:\s*(.+)$/m.exec(m[1]!)?.[1];
    return description ? { description, body: m![2]!.trim() } : undefined;
  } catch {
    return undefined;
  }
}
