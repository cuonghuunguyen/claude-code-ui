// Answer-first response format (GH-1052, docs/spec.md "Collapsible sections"): the markdown-style plugin's location and its rule text. Always on, no setting.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pluginDir } from "./builtin-plugins.ts";

/** The markdown-style plugin folder; undefined when there is none. */
export const markdownStylePluginDir = (base = import.meta.url) => pluginDir("markdown-style", base);

/** The rule as OpenCode's `system` text (the Claude hook adds the same text); undefined when `dir` is none or has no readable rule. */
export function markdownStyleSystem(dir: string | undefined): string | undefined {
  if (!dir) return undefined;
  try {
    return readFileSync(join(dir, "response-format.md"), "utf8").replace(/\r\n/g, "\n").trim() || undefined;
  } catch {
    return undefined;
  }
}
