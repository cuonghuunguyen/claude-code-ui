// @module-tag user-visible
// Ported from packages/web/src/diffs.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import InputDiff from "@/transcript/tool-card-input-diff.svelte";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => act(async () => root.render(null)));

it("an Edit diff shows a skeleton of its size, then the library's diff once the chunk has loaded", async () => {
  root.render(InputDiff, { tool: "Edit", input: { file_path: "/p/a.ts", old_string: "b = 2", new_string: "b = 3" } }); await settle();
  // First render: Suspense fallback (jsdom resolves the dynamic import a tick later).
  const box = el.querySelector('[data-testid="edit-diff"]')!;
  expect(box).not.toBeNull();
  await vi.waitFor(() => expect(el.querySelector("diffs-container")).not.toBeNull(), { timeout: 10_000 });
  expect(el.querySelector('[data-testid="diff-skeleton"]')).toBeNull();
});

const rows = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag} ${i}`).join("\n");

it("a rewritten 20000-line Edit shows a large-diff notice at once, no diff", { tags: ["regression"], timeout: 20000 }, async () => {
  const t0 = performance.now();
  root.render(InputDiff, { tool: "Edit", input: { file_path: "/p/big.ts", old_string: rows(20000, "old"), new_string: rows(20000, "new") } }); await settle();
  await vi.waitFor(() => expect(el.querySelector('[data-testid="large-diff"]')).not.toBeNull(), { timeout: 3000 });
  expect(el.querySelector('[data-testid="large-diff"]')!.textContent).toContain("Large diff not shown.");
  expect(el.querySelector("diffs-container")).toBeNull();
  expect(performance.now() - t0).toBeLessThan(3000);
});

it("Load anyway on a large Edit diff replaces the notice with the diff", { tags: ["regression"], timeout: 20000 }, async () => {
  root.render(InputDiff, { tool: "Edit", input: { file_path: "/p/big.ts", old_string: rows(600, "old"), new_string: rows(600, "new") } }); await settle();
  await vi.waitFor(() => expect(el.querySelector('[data-testid="large-diff"]')).not.toBeNull(), { timeout: 5000 });
  el.querySelector<HTMLElement>('[data-testid="load-large-diff"]')!.click(); await settle();
  await vi.waitFor(() => expect(el.querySelector("diffs-container")).not.toBeNull(), { timeout: 15_000 });
  expect(el.querySelector('[data-testid="large-diff"]')).toBeNull();
  // A caller that rebuilds equal file objects (transcript re-render) keeps the diff drawn.
  root.render(InputDiff, { tool: "Edit", input: { file_path: "/p/big.ts", old_string: rows(600, "old"), new_string: rows(600, "new") } }); await settle();
  await settle();
  expect(el.querySelector('[data-testid="large-diff"]')).toBeNull();
  expect(el.querySelector("diffs-container")).not.toBeNull();
});
