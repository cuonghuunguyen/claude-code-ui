// Answer-first response format (GH-1052, docs/spec.md "Collapsible sections"): the markdown-style plugin's location and its rule text. Always on, no setting.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The markdown-style plugin folder: the bundled dist copy, else the source checkout; undefined when neither exists. */
export function markdownStylePluginDir(base = import.meta.url): string | undefined {
  for (const u of [new URL("./plugins/markdown-style", base), new URL("../../../plugins/markdown-style", base)]) if (existsSync(fileURLToPath(u))) return fileURLToPath(u);
  return undefined;
}

/** The rule as OpenCode's `system` text (the Claude hook adds the same text); undefined when `dir` is none or has no readable rule. */
export function markdownStyleSystem(dir: string | undefined): string | undefined {
  if (!dir) return undefined;
  try {
    return readFileSync(join(dir, "response-format.md"), "utf8").replace(/\r\n/g, "\n").trim() || undefined;
  } catch {
    return undefined;
  }
}
