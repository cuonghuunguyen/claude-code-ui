import type { Component } from "svelte";
import type { NodeProps } from "./context";
import Details from "./markdown-details.svelte";

// Collapsible `<details>` sections (GH-1052): pure parts shared by the Svelte renderer; same rules as packages/web/src/markdown-details.tsx.

const FENCE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\1[`~]*[ \t]*(?=\n|$)|(?![\s\S]))/gm;

/** Whether `text` has more `<details>` opening than closing tags, outside code fences and spans. */
export function hasUnclosedDetails(text: string): boolean {
  if (!text.includes("<details")) return false;
  const plain = text.replace(FENCE, "").replace(/`[^`\n]*`/g, "");
  return (plain.match(/<details[\s>]/gi)?.length ?? 0) > (plain.match(/<\/details\s*>/gi)?.length ?? 0);
}

/** `components` entries of MessageResponse (React DETAILS_COMPONENTS): the card reads its `<summary>` itself. */
export const DETAILS_COMPONENTS: Record<string, Component<NodeProps>> = { details: Details as Component<NodeProps> };
