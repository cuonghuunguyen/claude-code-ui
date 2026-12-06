// @module-tag user-visible
// @module-tag regression
// Ported from packages/web/src/markdown-placeholders.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { createRoot, h, htmlSnippet, settle, textSnippet, type Element } from "@/lib/test-root.svelte.ts";
import { describe, expect, it } from "vitest";
import MathPlaceholderParagraph from "./math-placeholder-paragraph.svelte";

const html = async (el: Element) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  root.render(el); await settle();
  const out = host.innerHTML;
  root.unmount(); await settle();
  return out;
};
const text = (value: string) => ({ type: "text", value });
const p = (children: unknown[], snippet: ReturnType<typeof textSnippet>) =>
  h(MathPlaceholderParagraph, { node: { type: "element", tagName: "p", properties: {}, children }, children: snippet });

describe("plugin placeholders", () => {
  it("a paragraph starting with a $$ block reserves height, other paragraphs do not", async () => {
    expect(await html(p([text("$$\nx^2\n$$")], textSnippet("$$\nx^2\n$$")))).toContain("min-h-14");
    // An image-only paragraph keeps streamdown's rule: no <p> around the block.
    const img = { type: "element", tagName: "img", properties: {}, children: [] };
    expect(await html(p([img], htmlSnippet("<div></div>")))).not.toContain("<p");
    expect(await html(p([text("so \\(a+b\\) holds")], textSnippet("so \\(a+b\\) holds")))).not.toContain("min-h");
  });
});
