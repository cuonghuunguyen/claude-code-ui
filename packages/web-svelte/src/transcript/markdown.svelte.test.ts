// @module-tag user-visible
// Ported from packages/web/src/markdown.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, h, renderToStaticMarkup, settle, textSnippet } from "@/lib/test-root.svelte.ts";
import MessageResponse from "@/markdown/message-response.svelte";
import { describe, expect, it } from "vitest";
import UserMarkdown from "./user-markdown.svelte";

describe("tables in a chat reply", () => {
  const rows = Array.from({ length: 40 }, (_, i) => `| r${i} | v${i} |`).join("\n");
  const table = `| a | b |\n|---|---|\n${rows}\n`;
  it("a chat reply keeps the table in a box capped at 300px; the Files preview passes tableMaxHeight 0 and shows it full height", () => {
    const capped = renderToStaticMarkup(h(MessageResponse, { mode: "static", children: textSnippet(table) }));
    expect(capped).toMatch(/max-height:\s*300px/);
    const full = renderToStaticMarkup(h(MessageResponse, { mode: "static", tableMaxHeight: 0, children: textSnippet(table) }));
    expect(full).not.toMatch(/max-height:\s*300px/);
  });
});

describe("collapsible <details> sections (GH-1052)", () => {
  // jsdom has no scrollTo; the streaming renderer calls it from an animation frame.
  Element.prototype.scrollTo ??= () => {};
  const reply = "Short answer.\n\n<details>\n<summary>Why this works</summary>\n\n## Background\n\nInner **bold** text.\n\n```ts\nconst a = 1;\n```\n\n</details>\n\nAfter.";
  const mount = async (node: React.ReactNode) => {
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    root.render(node); await settle();
    return { el, unmount: () => (root.unmount(), el.remove()) };
  };
  const trigger = (el: Element) => el.querySelector<HTMLElement>("[data-details] [data-slot=collapsible-trigger]")!;

  it("starts closed with the summary as the row, opens on click and renders the inner Markdown", async () => {
    const { el, unmount } = await mount(h(MessageResponse, { mode: "static", children: textSnippet(reply) }));
    expect(trigger(el).textContent).toContain("Why this works");
    expect(trigger(el).getAttribute("aria-expanded")).toBe("false");
    expect(el.textContent).toContain("Short answer.");
    expect(el.textContent).toContain("After.");
    expect(el.textContent).not.toContain("Inner");
    trigger(el).click(); await settle();
    expect(trigger(el).getAttribute("aria-expanded")).toBe("true");
    expect(el.querySelector("h2")?.textContent).toBe("Background");
    expect(el.querySelector('[data-streamdown="strong"]')?.textContent).toBe("bold");
    expect(el.querySelector('[data-streamdown="code-block"]')?.textContent).toContain("const a = 1;");
    expect(el.textContent).not.toContain("<details>");
    unmount();
  });

  it("<details open> starts open; a missing <summary> is labelled Details; nested sections fold on their own", async () => {
    const { el, unmount } = await mount(
      h(MessageResponse, { mode: "static", children: textSnippet("<details open>\n\nOuter text.\n\n<details>\n<summary>Inner</summary>\n\nDeep text.\n\n</details>\n\n</details>") }),
    );
    const [outer, inner] = [...el.querySelectorAll<HTMLElement>("[data-details] [data-slot=collapsible-trigger]")];
    expect(outer!.textContent).toContain("Details");
    expect(outer!.getAttribute("aria-expanded")).toBe("true");
    expect(el.textContent).toContain("Outer text.");
    expect(inner!.textContent).toContain("Inner");
    expect(inner!.getAttribute("aria-expanded")).toBe("false");
    expect(el.textContent).not.toContain("Deep text.");
    unmount();
  });

  it("while streaming, an unclosed section stays closed with a streaming hint; the closed one has none", async () => {
    const open = "<details>\n<summary>Why</summary>\n\nPartial text";
    const a = await mount(h(MessageResponse, { mode: "streaming", isAnimating: true, children: textSnippet(open) }));
    expect(trigger(a.el).getAttribute("aria-expanded")).toBe("false");
    expect(a.el.querySelector("[data-details-streaming]")).not.toBeNull();
    a.unmount();
    const b = await mount(h(MessageResponse, { mode: "streaming", isAnimating: true, children: textSnippet(`${open}\n\n</details>`) }));
    expect(b.el.querySelector("[data-details-streaming]")).toBeNull();
    b.unmount();
  });

  it("a section opened while its text streams stays open while the text grows and when the animation ends", async () => {
    const head = "Short.\n\n<details>\n<summary>Why</summary>\n\nBody";
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    root.render(MessageResponse, { mode: "streaming", isAnimating: true, children: textSnippet(head) }); await settle();
    trigger(el).click(); await settle();
    root.render(MessageResponse, { mode: "streaming", isAnimating: true, children: textSnippet(`${head} text more`) }); await settle();
    expect(trigger(el).getAttribute("aria-expanded")).toBe("true");
    root.render(MessageResponse, { mode: "streaming", isAnimating: false, children: textSnippet(`${head} text more\n\n</details>\n\nTail`) }); await settle();
    expect(trigger(el).getAttribute("aria-expanded")).toBe("true");
    expect(el.textContent).toContain("Body text more");
    root.unmount();
    el.remove();
  });

  it("a <details> inside a code fence is no open section", async () => {
    const { el, unmount } = await mount(h(MessageResponse, { mode: "streaming", isAnimating: true, children: textSnippet("Use:\n\n```html\n<div>\n<details>\n```\n\nDone") }));
    expect(el.querySelector("[data-details]")).toBeNull();
    unmount();
  });

  it("a user message keeps typed <details> as visible text", async () => {
    const { el, unmount } = await mount(h(UserMarkdown, { text: "<details><summary>x</summary>y</details>" }));
    expect(el.querySelector("[data-details]")).toBeNull();
    expect(el.textContent).toContain("<details>");
    unmount();
  });
});
