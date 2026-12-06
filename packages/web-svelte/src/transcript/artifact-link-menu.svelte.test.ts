// @module-tag user-visible
// Ported from packages/web/src/artifact-link-menu.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-512: a claude.ai artifact link opens a menu (card: Preview / Open in tab / Open on claude.ai; assistant text: Open in tab / Open on claude.ai).
import { WithContext, act, constant, createRoot, h, settle, textSnippet } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import MessageResponse from "@/markdown/message-response.svelte";
import ArtifactPreview from "./artifact-preview.svelte";
import { ArtifactPreviewContext, ArtifactTabContext, ArtifactUrlContext } from "@/lib/context.ts";
import { FILE_LINK_PROPS } from "@/files/file-links.ts";
import type { ToolCall } from "@web/store.ts";
import ToolCard from "./tool-card.svelte";

const URL = "https://claude.ai/artifact/PoBGcADWcBidR9fyEttcXn";
const call = (file = "/tmp/page.html"): ToolCall => ({ type: "tool_call", id: "p1", toolUseId: "p1", tool: "Artifact", input: { action: "publish", file_path: file, title: "T" }, status: "done" });
const out = { type: "tool_result", toolUseId: "p1", output: `Published ${URL}`, isError: false } as never;
const load = async () => ({ url: "/artifact/x/a.html", size: 1, mtime: 1 });

const el = document.body.appendChild(document.createElement("div"));
const root = createRoot(el);
afterEach(async () => {
  root.render(null); await settle();
  document.querySelectorAll("[role=menu]").forEach((n) => n.remove());
});
const render = (n: React.ReactNode) => act(async () => root.render(n));
const card = (tab?: () => void, c = call()) =>
  render(
    h(WithContext, { setup: () => ArtifactTabContext.set(tab), child: h(WithContext, { setup: () => ArtifactPreviewContext.set(load), child: h(ToolCard, { call: c, result: out, awaiting: true }) }) }),
  );
const link = () => el.querySelector<HTMLAnchorElement>(`a[href="${URL}"]`)!;
const click = (init: MouseEventInit = {}) => {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  act(() => void link().dispatchEvent(e));
  return e;
};
const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];

it("a previewable artifact link opens Preview / Open in tab / Open on claude.ai", { tags: ["regression"] }, async () => {
  await card(() => {});
  const e = click();
  expect(e.defaultPrevented).toBe(true);
  await ((await new Promise((r) => setTimeout(r, 20)))); await settle();
  expect(items().map((i) => i.dataset.testid)).toEqual(["artifact-link-preview", "artifact-link-tab", "artifact-link-claude"]);
  const a = items()[2] as HTMLAnchorElement;
  expect(a.getAttribute("href")).toBe(URL);
  expect(a.target).toBe("_blank");
  expect(a.rel).toContain("noopener");
});

it("Preview expands the inline preview", { tags: ["regression"] }, async () => {
  await card(() => {});
  expect(el.querySelector("[data-testid=artifact-preview-toggle]")).not.toBeNull();
  click();
  await ((await new Promise((r) => setTimeout(r, 20)))); await settle();
  items()[0]!.click(); await settle();
  expect(el.querySelector("[data-testid=artifact-preview-toggle]")).toBeNull();
  expect(el.textContent).toContain("Hide preview");
});

it("Open in tab calls the ArtifactTabContext with the part id", { tags: ["regression"] }, async () => {
  const tab = vi.fn();
  await card(tab);
  click();
  await ((await new Promise((r) => setTimeout(r, 20)))); await settle();
  items()[1]!.click(); await settle();
  expect(tab).toHaveBeenCalledWith("p1");
});

it("Escape returns the focus to the link", { tags: ["regression"] }, async () => {
  await card(() => {});
  link().focus();
  click({ detail: 0 });
  await ((await new Promise((r) => setTimeout(r, 50)))); await settle();
  expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
  await ((await new Promise((r) => setTimeout(r, 50)))); await settle();
  expect(document.activeElement).toBe(link());
});

it("without ArtifactTabContext the link is a plain new-tab link; a non-html publish keeps the plain link", { tags: ["regression"] }, async () => {
  await card(undefined);
  expect(click().defaultPrevented).toBe(false);
  expect(link().getAttribute("aria-haspopup")).toBeNull();
  await card(() => {}, call("/tmp/a.txt"));
  expect(click().defaultPrevented).toBe(false);
});

it("ArtifactPreview: a controlled open follows the prop", { tags: ["regression"] }, async () => {
  await render(
    h(WithContext, { setup: () => ArtifactPreviewContext.set(load), child: h(ArtifactPreview, { partId: "p1", title: "T", open: true }) }),
  );
  expect(el.textContent).toContain("Hide preview");
  await render(
    h(WithContext, { setup: () => ArtifactPreviewContext.set(load), child: h(ArtifactPreview, { partId: "p1", title: "T", open: false }) }),
  );
  expect(el.textContent).toContain("Show preview");
});

const md = (urls?: Map<string, string>, tab?: () => void) =>
  render(
    h(WithContext, { setup: () => ArtifactTabContext.set(tab), child: h(WithContext, { setup: () => ArtifactUrlContext.set(constant(urls)), child: h(MessageResponse, { mode: "static", ...FILE_LINK_PROPS, children: textSnippet(`See [the page](${URL}) and [other](https://claude.ai/artifact/other).`) }) }) }),
  ).then(() => act(async () => void (await new Promise((r) => setTimeout(r, 50)))));

it("a claude.ai link of a session publish in assistant text offers Open in tab and Open on claude.ai, no Preview; an unknown claude.ai link stays plain", async () => {
  const tab = vi.fn();
  await md(new Map([[URL, "p1"]]), tab);
  // Only the known publish link carries the menu.
  expect(el.querySelectorAll("[aria-haspopup=menu]").length).toBe(1);
  expect(el.textContent).toContain("other");
  expect(click().defaultPrevented).toBe(true);
  await ((await new Promise((r) => setTimeout(r, 20)))); await settle();
  expect(items().map((i) => i.dataset.testid)).toEqual(["artifact-link-tab", "artifact-link-claude"]);
  items()[0]!.click(); await settle();
  expect(tab).toHaveBeenCalledWith("p1");
});
