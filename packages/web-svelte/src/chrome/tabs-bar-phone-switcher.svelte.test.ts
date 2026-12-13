// @module-tag user-visible
// Ported from packages/web/src/tabs-bar-phone-switcher.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-417: the phone tab switcher switches tabs only on a pick of a row, never because the tab list changed.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TabsBar from "./tabs-bar.svelte";
import { type TabInfo } from "./tabs-bar.ts";
import { NEW_TAB, replaceTab } from "@web/tabs.ts";
import { resetPageForTests, seen, setRecommendationHost } from "@web/recommendations.ts";

const INFO: Record<string, TabInfo> = {
  a: { title: "Alpha", cwd: "/p/a", state: "idle", unread: false },
  b: { title: "Beta", cwd: "/p/a", state: "idle", unread: false },
  c: { title: "Gamma", cwd: "/p/b", state: "idle", unread: false },
  x: { title: "Untitled", cwd: "/p/a", state: "running", unread: false },
  [NEW_TAB]: { title: "New session", unread: false },
};

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => (root?.unmount(), (root = undefined), document.body.replaceChildren(), localStorage.clear(), resetPageForTests(), setRecommendationHost(undefined), vi.unstubAllGlobals()));
beforeEach(() => {
  // jsdom has no pointer capture; the select's trigger reads it on pointerdown.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.setPointerCapture ??= () => {};
});
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const rows = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];

/** TabsBar on the phone; `bar(tabs, activeId)` re-renders it as App would. */
function mount() {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const onSelect = vi.fn();
  const bar = (tabs: string[], activeId: string) =>
    act(async () => root!.render(TabsBar, { tabs: tabs, activeId: activeId, info: (id: string) => INFO[id]!, onSelect: onSelect, onClose: () => {}, onMove: () => {}, onMoveGroup: () => {}, onMoveGroupTo: () => {}, onNew: () => {}, onAction: () => {}, onRenamed: () => {} }));
  const trigger = () => el.querySelector<HTMLElement>('[data-testid="tab-switcher"]')!;
  // The bits-ui Select opens on the left button's pointerdown.
  const openList = async () => {
    trigger().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" })); await settle();
    await wait(60);
  };
  const closeList = async () => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
    await wait(60);
  };
  return { onSelect, bar, openList, closeList, trigger };
}

it("phone: the New session tab turning into the session its first prompt created keeps that session shown", { tags: ["regression"] }, async () => {
  const { onSelect, bar, openList, closeList } = mount();
  await bar(["a", "b"], "a");
  let tabs = ["a", "b", NEW_TAB];
  await bar(tabs, NEW_TAB);
  // The list was opened once on this page: base-ui keeps it mounted from then on.
  await openList();
  expect(rows().length).toBe(3);
  await closeList();
  onSelect.mockClear();
  tabs = replaceTab(tabs, NEW_TAB, "x");
  await bar(tabs, "x");
  await wait(60);
  expect(onSelect).not.toHaveBeenCalled();
});

it("phone: a /clear that puts the active tab on a new session keeps that session shown", { tags: ["regression"] }, async () => {
  const { onSelect, bar, openList, closeList } = mount();
  // The switcher mounts on Beta, then the user goes to Alpha.
  await bar(["a", "b", "c"], "b");
  await bar(["a", "b", "c"], "a");
  await openList();
  await closeList();
  onSelect.mockClear();
  // App's follow(): the tab of `a` now shows its heir `x`, and `x` is opened.
  const tabs = replaceTab(["a", "b", "c"], "a", "x");
  await bar(tabs, "x");
  await wait(60);
  expect(onSelect).not.toHaveBeenCalled();
});

it("phone: a tap on a row of the switcher still switches to its tab", { tags: ["regression"] }, async () => {
  const { onSelect, bar, openList } = mount();
  await bar(["a", "b", "c"], "a");
  await openList();
  const row = rows().find((r) => r.textContent?.includes("Gamma"))!;
  await act(async () => {
    row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch" }));
    row.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerType: "touch" }));
    row.click();
  });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("c");
});

it("phone: Enter on a highlighted row of the switcher switches to its tab", { tags: ["regression"] }, async () => {
  const { onSelect, bar, openList, trigger } = mount();
  await bar(["a", "b", "c"], "a");
  await openList();
  const row = rows().find((r) => r.textContent?.includes("Beta"))!;
  // bits-ui highlights a row under the pointer (it keeps the focus on the list, rows are never focused); Enter picks the highlighted one.
  row.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })); await settle();
  // The focus stays on the trigger (rows are never focused): the key goes there.
  trigger().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await settle();
  await wait(20);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("b");
});

it("phone: the third pick of a neighbour tab shows the swipe tip", async () => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("40rem"), addEventListener() {}, removeEventListener() {} }));
  const show = vi.fn();
  setRecommendationHost({ blocked: () => false, show });
  const { onSelect, bar, openList } = mount();
  await bar(["a", "b", "c"], "a");
  const pick = async (title: string) => {
    await openList();
    const row = rows().find((r) => r.textContent?.includes(title))!;
    await act(async () => {
      row.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch" }));
      row.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerType: "touch" }));
      row.click();
    });
    await wait(60);
  };
  await pick("Gamma"); // not a neighbour: not counted
  await pick("Beta");
  await pick("Beta");
  expect(show).not.toHaveBeenCalled();
  await pick("Beta");
  expect(onSelect).toHaveBeenCalledTimes(4);
  expect(seen("adjacentPick")).toBe(3);
  expect(show).toHaveBeenCalledExactlyOnceWith("Tip: swipe up or down on the tab name to switch tabs.", undefined);
});

it.each([
  ["terminal", "Terminal"],
  ["artifact", "Sales dashboard"],
  ["artifacts", "Artifacts"],
] as const)("phone: the switcher lists a %s pane tab as a row with its title", async (kind, title) => {
  const info = (id: string): TabInfo => (id === "pane" ? { title, kind, cwd: "/p/a", unread: false, transcript: false } : INFO[id]!);
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root!.render(TabsBar, { tabs: ["a", "pane"], activeId: "a", info: info, onSelect: () => {}, onClose: () => {}, onMove: () => {}, onMoveGroup: () => {}, onMoveGroupTo: () => {}, onNew: () => {}, onAction: () => {}, onRenamed: () => {} }); await settle();
  el.querySelector<HTMLElement>('[data-testid="tab-switcher"]')!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" })); await settle();
  await wait(60);
  const row = rows().find((r) => r.textContent?.includes(title))!;
  expect(row).toBeTruthy();
});

it("phone: a running row shows the spinner and no running text; its accessible name keeps running", { tags: ["regression"] }, async () => {
  const { bar, openList } = mount();
  await bar(["a", "x"], "a");
  await openList();
  const row = rows().find((r) => r.textContent?.includes("Untitled"))!;
  expect(row.textContent).not.toContain("running");
  expect(row.querySelector("svg.animate-spin")).not.toBeNull();
  expect(row.getAttribute("aria-label")).toMatch(/^Untitled.*, running$/);
});
