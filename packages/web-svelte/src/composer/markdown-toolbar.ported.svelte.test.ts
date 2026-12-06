// @module-tag user-visible
// Ported from packages/web/src/markdown-toolbar.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SessionPane from "@/transcript/session-pane.svelte";
import { clearDrafts } from "@web/drafts.ts";
import { emptySession } from "@web/store.ts";

Element.prototype.scrollIntoView ??= () => {};

const noop = () => {};
let unmount = noop;
afterEach(() => unmount());
// The box stores its draft per session id: a draft typed by an earlier case must not fill this case's box.
beforeEach(() => {
  localStorage.clear();
  clearDrafts();
});

async function render(over: Partial<ComponentProps<typeof SessionPane>> = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const props: ComponentProps<typeof SessionPane> = {
    scrollKey: 0,
    onInserted: noop,
    session: { id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] },
    view: emptySession(),
    models: [],
    onModel: noop,
    onMode: noop,
    onEffort: noop,
    onUpload: async () => "/tmp/u/x.txt",
    onPrompt: async () => {},
    onSearch: async () => [],
    onInterrupt: noop,
    onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }),
    onRewind: async () => {},
    onRespond: noop,
    onAnswer: noop,
    onBash: async () => {},
    connected: true,
    ...over,
  };
  root.render(SessionPane, { ...props }); await settle();
  unmount = () => (root.unmount(), el.remove());
  const byId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  return { el, byId, box: el.querySelector("textarea")!, rerender: (p: Partial<ComponentProps<typeof SessionPane>>) => act(async () => root.render(SessionPane, { ...props, ...p })) };
}

async function type(box: HTMLTextAreaElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Dispatches a keydown on `target`; returns true when nobody called preventDefault. */
async function key(target: HTMLElement, init: KeyboardEventInit) {
  let ok = true;
  await ((ok = target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })))); await settle();
  return ok;
}

const select = (box: HTMLTextAreaElement, a: number, b: number) => act(async () => (box.focus(), box.setSelectionRange(a, b)));

const click = (el: HTMLElement) =>
  act(async () => {
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    el.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    el.click();
  });

it("the toolbar has six labelled buttons with tooltips, one Tab stop", async () => {
  const { byId } = await render();
  const buttons = [...byId("markdown-toolbar")!.querySelectorAll("button")];
  expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["Bold", "Italic", "Inline code", "Code block", "Link", "Bullet list"]);
  expect(buttons[0]!.title).toContain("Ctrl+B");
  expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
  buttons[0]!.focus(); await settle();
  buttons[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); await settle();
  expect(document.activeElement).toBe(buttons[1]);
  expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1, -1, -1]);
});

it("clicking Bold wraps the selection, keeps focus in the box, and Enter sends the markdown", async () => {
  const onPrompt = vi.fn(async () => {});
  const { byId, box } = await render({ onPrompt });
  await type(box, "hi");
  await select(box, 0, 2);
  await click(byId("format-bold")!);
  expect(box.value).toBe("**hi**");
  expect(document.activeElement).toBe(box);
  await key(box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("**hi**", []);
});

it("Ctrl+B / Ctrl+I / Ctrl+E format the selection and are default-prevented, so the window sidebar shortcut does not run", async () => {
  const seen: boolean[] = [];
  const spy = (e: KeyboardEvent) => void seen.push(e.defaultPrevented);
  window.addEventListener("keydown", spy);
  try {
    for (const [k, out] of [["b", "**hi**"], ["i", "*hi*"], ["e", "`hi`"]] as const) {
      const { box } = await render();
      await type(box, "hi");
      await select(box, 0, 2);
      expect(await key(box, { key: k, ctrlKey: true })).toBe(false);
      expect(box.value).toBe(out);
      unmount();
    }
    expect(seen).toEqual([true, true, true]);
  } finally {
    window.removeEventListener("keydown", spy);
  }
});

it("Ctrl+B with focus outside the prompt box reaches the window shortcut handler untouched", async () => {
  const { byId } = await render();
  expect(await key(byId("format-bold")!, { key: "b", ctrlKey: true })).toBe(true);
});

it("Ctrl+Shift+B and Ctrl+B while composing are not formatting", async () => {
  const { box } = await render();
  await type(box, "hi");
  await select(box, 0, 2);
  expect(await key(box, { key: "B", ctrlKey: true, shiftKey: true })).toBe(true);
  expect(await key(box, { key: "b", ctrlKey: true, isComposing: true })).toBe(true);
  expect(box.value).toBe("hi");
});

it("bash mode hides the toolbar and Ctrl+B does not format there; / still opens the picker afterwards", async () => {
  const { byId, box, rerender } = await render();
  await rerender({ view: { ...emptySession(), commands: [{ name: "review", description: "", argumentHint: "" }] } });
  expect(byId("markdown-toolbar")).not.toBeNull();
  await key(box, { key: "!" });
  expect(byId("markdown-toolbar")).toBeNull();
  expect(byId("bash-mode")).not.toBeNull();
  expect(await key(box, { key: "b", ctrlKey: true })).toBe(true);
  await key(box, { key: "Escape" });
  expect(byId("markdown-toolbar")).not.toBeNull();
  await type(box, "/re");
  expect(box.getAttribute("aria-expanded")).toBe("true");
});
