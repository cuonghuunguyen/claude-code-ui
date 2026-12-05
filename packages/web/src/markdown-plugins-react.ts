import { cjk } from "@streamdown/cjk";
import { useEffect, useMemo, useState } from "react";
import { listeners, load, loaded, markdownNeeds, type MarkdownPlugins } from "./markdown-plugins.ts";

/** The plugins `text` needs, as far as they have loaded; a re-render follows each load. Stable while nothing loads. */
export function useMarkdownPlugins(text: string): MarkdownPlugins {
  const needs = useMemo(() => markdownNeeds(text), [text]);
  const [, bump] = useState(0);
  useEffect(() => {
    const want = (["code", "math", "mermaid"] as const).filter((n) => needs[n] && !loaded[n]);
    if (!want.length) return;
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    for (const n of want) load(n);
    return () => void listeners.delete(l);
  }, [needs]);
  const code = needs.code ? loaded.code : undefined;
  const math = needs.math ? loaded.math : undefined;
  const mermaid = needs.mermaid ? loaded.mermaid : undefined;
  return useMemo(() => ({ cjk, ...(code && { code }), ...(math && { math }), ...(mermaid && { mermaid }) }), [code, math, mermaid]);
}
