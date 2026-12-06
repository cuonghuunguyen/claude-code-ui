// @module-tag user-visible
// Ported from packages/web/src/diffs.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import InputDiff from "@/transcript/tool-card-input-diff.svelte";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
