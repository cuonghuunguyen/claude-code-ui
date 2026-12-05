// Svelte side of packages/web/src/markdown-plugins.ts (React: markdown-plugins-react.ts): katex, mermaid and shiki load once, when a text needs them.
import { cjk } from "@streamdown/cjk";
import { createSubscriber } from "svelte/reactivity";
import { listeners, load, loaded, markdownNeeds, type MarkdownPlugins } from "@web/markdown-plugins";

// Re-runs every reader once a plugin has loaded.
const track = createSubscriber((update) => {
  listeners.add(update);
  return () => void listeners.delete(update);
});

// One object per combination, so the remark/rehype lists built from it (and the cached processor) stay the same while nothing loads.
const combos = new Map<string, MarkdownPlugins>();

/** The plugins `text` needs, as far as they have loaded; reactive (a reader re-runs on each load). Starts the missing loads. */
export function markdownPlugins(text: string): MarkdownPlugins {
  track();
  const needs = markdownNeeds(text);
  for (const n of ["code", "math", "mermaid"] as const) if (needs[n] && !loaded[n]) void load(n);
  const code = needs.code ? loaded.code : undefined;
  const math = needs.math ? loaded.math : undefined;
  const mermaid = needs.mermaid ? loaded.mermaid : undefined;
  const key = `${+!!code}${+!!math}${+!!mermaid}`;
  let p = combos.get(key);
  if (!p || p.code !== code || p.math !== math || p.mermaid !== mermaid) combos.set(key, (p = { cjk, ...(code && { code }), ...(math && { math }), ...(mermaid && { mermaid }) }));
  return p;
}
