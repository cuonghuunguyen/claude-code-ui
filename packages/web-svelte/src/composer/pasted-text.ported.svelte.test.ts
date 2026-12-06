// @module-tag user-visible
// Ported from packages/web/src/pasted-text.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, collapse, createRoot, h, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import Host from "./pasted-text-test-host.svelte";
import PasteChips from "./pasted-text-paste-chips.svelte";
import PastedBlock from "./pasted-text.svelte";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => act(() => root.render(null)));

const body = Array.from({ length: 200 }, (_, i) => `line-${i + 1}`).join("\n");

it("PastedBlock is collapsed with the line count and expands on click", async () => {
  root.render(PastedBlock, { body: body, id: "t:0" }); await settle();
  const trigger = el.querySelector<HTMLButtonElement>('[data-testid="pasted-block"]')!;
  expect(trigger.textContent).toContain("Pasted text · 199 lines");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  trigger.click(); await settle();
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(el.querySelector('[data-testid="pasted-block-body"]')?.textContent).toContain("line-200");
});

it("PastedBlock stays expanded when its bubble remounts (pending prompt replaced by the echo, scrolled out of the window)", async () => {
  const Pending = () => h(Host, { wrap: "div", body, id: "m1:0" });
  const Echoed = () => h(Host, { wrap: "section", body, id: "m1:0" });
  root.render(Pending()); await settle();
  el.querySelector<HTMLButtonElement>('[data-testid="pasted-block"]')!.click(); await settle();
  expect(el.querySelector('[data-testid="pasted-block-body"]')).not.toBeNull();
  root.render(Echoed()); await settle(); // another element type: the block remounts
  expect(el.querySelector('[data-testid="pasted-block"]')!.getAttribute("aria-expanded")).toBe("true");
  expect(el.querySelector('[data-testid="pasted-block-body"]')?.textContent).toContain("line-200");
  root.render(PastedBlock, { body: body, id: "m2:0" }); await settle(); // another block stays collapsed
  expect(el.querySelector('[data-testid="pasted-block"]')!.getAttribute("aria-expanded")).toBe("false");
  el.querySelector<HTMLButtonElement>('[data-testid="pasted-block"]')!.click(); await settle();
  root.render(PastedBlock, { body: body, id: "m1:0" }); await settle(); // collapsing again is remembered too
  el.querySelector<HTMLButtonElement>('[data-testid="pasted-block"]')!.click(); await settle();
  root.render(Pending()); await settle();
  expect(el.querySelector('[data-testid="pasted-block"]')!.getAttribute("aria-expanded")).toBe("false");
});

it("PasteChips shows one chip per token in text order; Remove calls onRemove with its id; View opens the full text", async () => {
  const onRemove = vi.fn();
  const onExpand = vi.fn();
  const text = "x [Pasted text #2 +199 lines] y [Pasted text #1 +3 lines] [Pasted text #9]";
  root.render(PasteChips, { text: text, pastes: { 1: "a\nb\nc\nd", 2: body }, onRemove: onRemove, onExpand: onExpand }); await settle();
  const chips = [...el.querySelectorAll('[data-testid="paste-chip"]')];
  expect(chips.map((c) => collapse(c.textContent))).toEqual(["Pasted text #2 · 199 lines", "Pasted text #1 · 3 lines"]);
  el.querySelector<HTMLButtonElement>('[aria-label="Remove pasted text #1"]')!.click(); await settle();
  expect(onRemove).toHaveBeenCalledWith(1);
  el.querySelector<HTMLButtonElement>('[aria-label="Expand pasted text #2 into the prompt"]')!.click(); await settle();
  expect(onExpand).toHaveBeenCalledWith(2);
  el.querySelector<HTMLButtonElement>('[aria-label="View pasted text #2"]')!.click(); await settle();
  const viewer = document.querySelector('[data-testid="paste-viewer"]');
  expect(viewer?.textContent).toContain("line-200");
});

it("Expand on a chip of the prompt box replaces its token with the pasted text and removes the chip", async () => {
  const { default: SessionPane } = await import("@/transcript/session-pane.svelte");
  const { emptySession } = await import("@web/store.ts");
  const noop = () => {};
  root.render(SessionPane, { scrollKey: 0, onInserted: noop, session: { id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] }, view: emptySession(), models: [], onModel: noop, onMode: noop, onEffort: noop, onUpload: async () => "/tmp/u/x.txt", onPrompt: async () => {}, onSearch: async () => [], onInterrupt: noop, onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }), onRewind: async () => {}, onRespond: noop, onAnswer: noop, connected: true }); await settle();
  const box = el.querySelector("textarea")!;
  const e = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: { files: [], getData: () => body } });
  box.dispatchEvent(e); await settle();
  expect(box.value).toBe("[Pasted text #1 +199 lines]");
  expect(el.querySelectorAll('[data-testid="paste-chip"]')).toHaveLength(1);
  el.querySelector<HTMLButtonElement>('[aria-label="Expand pasted text #1 into the prompt"]')!.click(); await settle();
  expect(box.value).toBe(body);
  expect(el.querySelectorAll('[data-testid="paste-chip"]')).toHaveLength(0);
});
