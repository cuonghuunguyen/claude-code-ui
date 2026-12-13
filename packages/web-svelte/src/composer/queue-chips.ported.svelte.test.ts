// @module-tag user-visible
// Ported from packages/web/src/queue-chips.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, h as hx, settle, type Element as TestElement } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { QueuedPrompt } from "@claude-ui/protocol";
import QueueChips from "./queue-chips.svelte";

let unmount = () => {};
afterEach(() => unmount());

const item = (id: string, text: string, imageCount = 0): QueuedPrompt => ({ id, text, imageCount });

async function render(ui: TestElement) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(ui); await settle();
  unmount = () => (root.unmount(), el.remove());
  return el;
}
const click = (el: Element | null | undefined) => act(async () => void (el as HTMLElement).click());

it("GH-443: a failed bash item shows why it did not run", { tags: ["regression"] }, async () => {
  const el = await render(hx(QueueChips, { items: [{ ...item("a", "ls"), bash: true, error: "outside the allowlisted roots: /x" }, item("b", "ok")], onSendNow: () => {}, onEdit: () => {}, onDelete: () => {} }));
  const rows = el.querySelectorAll("li");
  expect(rows[0]!.textContent).toContain("Not run: outside the allowlisted roots: /x");
  expect(rows[1]!.textContent).not.toContain("Not run");
});

it("a brief item shows its label, no Edit, and a named Delete", async () => {
  const el = await render(hx(QueueChips, { items: [{ ...item("a", '<claude-ui-brief part="m:0"/>\nlong prompt'), brief: true }], onSendNow: () => {}, onEdit: () => {}, onDelete: () => {} }));
  const row = el.querySelector("li")!;
  expect(row.textContent).toContain("Brief for your mark");
  expect(row.textContent).not.toContain("long prompt");
  expect(row.querySelector('[data-action="edit"]')).toBeNull();
  // A brief never steers into a running turn: no Send now either.
  expect(row.querySelector('[data-action="send"]')).toBeNull();
  expect(row.querySelector('[aria-label="Delete queued brief"]')).not.toBeNull();
});
