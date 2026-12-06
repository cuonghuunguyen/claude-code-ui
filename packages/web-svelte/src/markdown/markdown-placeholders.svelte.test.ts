// @module-tag user-visible
// @module-tag regression
// Ported from packages/web/src/markdown-placeholders.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createElement, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { beforeAll, describe, expect, it } from "vitest";
import MathPlaceholderParagraph from "./math-placeholder-paragraph.svelte";

beforeAll(() => void ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true));

const html = async (el: ReturnType<typeof createElement>) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  root.render(el); await settle();
  const out = host.innerHTML;
  root.unmount(); await settle();
  return out;
};

describe("plugin placeholders", () => {
  it("a paragraph starting with a $$ block reserves height, other paragraphs do not", async () => {
    expect(await html(createElement(MathPlaceholderParagraph, null, ["$$", "\n", "x^2", "\n", "$$"]))).toContain("min-h-14");
    // An image-only paragraph keeps streamdown's rule: no <p> around the block.
    const img = createElement("div", { node: { tagName: "img" } } as never);
    expect(await html(createElement(MathPlaceholderParagraph, null, img))).not.toContain("<p");
    expect(await html(createElement(MathPlaceholderParagraph, null, "so \\(a+b\\) holds"))).not.toContain("min-h");
  });
});
