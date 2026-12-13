// @module-tag user-visible
// Ported from packages/web/src/locate-ring.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-517: shake to locate rings the active tab (or its group chip) and the active sidebar row.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import TabsBar from "@/chrome/tabs-bar.svelte";
import { type TabInfo } from "@/chrome/tabs-bar.ts";
import SessionList from "@/chrome/sidebar.svelte";
import { saveShakeLocate, ringLocate } from "@web/locate.ts";
import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
import { NEW_TAB } from "@web/tabs.ts";

const T = (title: string, cwd: string): TabInfo => ({ title, cwd, group: cwd, state: "idle", unread: false });
const INFO: Record<string, TabInfo> = { [NEW_TAB]: { title: "New session", unread: false }, a1: T("First", "/p/alpha"), a2: T("Second", "/p/alpha"), b1: T("Beta one", "/p/beta") };
const row = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/alpha", title, state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: [], lastActivity: Date.now(), archived: false, transcript: true });
const LIST = [row("a", "Fix login"), row("b", "Docs")];
const noop = { onSelect: () => {}, onClose: () => {}, onMove: () => {}, onMoveGroup: () => {}, onMoveGroupTo: () => {}, onNew: () => {}, onAction: () => {}, onRenamed: () => {} };

// The tab strip and the sidebar list each in their own root (the React test rendered both in one fragment).
let roots: ReturnType<typeof createRoot>[] = [];
const scroll = vi.fn();
const mm = window.matchMedia;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  Element.prototype.scrollIntoView = scroll;
});
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
  window.matchMedia = mm;
  scroll.mockClear();
  vi.useRealTimers();
});

const mount = async (o: { activeId?: string; sessionId?: string; compact?: boolean } = {}) => {
  if (!roots.length) {
    for (let i = 0; i < 2; i++) {
      const el = document.createElement("div");
      document.body.append(el);
      roots.push(createRoot(el));
    }
  }
  roots[0]!.render(TabsBar, { ...noop, compact: o.compact, tabs: ["a1", "a2", "b1"], activeId: o.activeId ?? "a2", info: (id: string) => INFO[id]! });
  roots[1]!.render(SessionList, { list: LIST, projects: ["/p/alpha"], state: (s: SessionListItem) => s.state, unread: new Set(), activeId: o.sessionId, onOpen: () => {}, onNew: () => {}, onRemove: () => {}, onOpenProject: () => {}, onAction: () => {}, onRenamed: () => {} });
  await settle();
};
const shake = () =>
  act(() => {
    for (const x of [300, 360, 300, 360, 300, 360]) {
      const e = new PointerEvent("pointermove", { clientX: x, pointerType: "mouse", bubbles: true });
      if (e.pointerType !== "mouse") Object.defineProperty(e, "pointerType", { value: "mouse" });
      window.dispatchEvent(e);
    }
  });
const rung = () => [...document.querySelectorAll("[data-locate]")];

it("shake rings the active tab and the active sidebar row, and the ring ends after 1.5 s", async () => {
  await mount({ sessionId: "a" });
  await shake();
  expect(document.querySelector('[data-tab-id="a2"]')!.hasAttribute("data-locate")).toBe(true);
  expect(document.querySelector('[data-session-id="a"]')!.hasAttribute("data-locate")).toBe(true);
  expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: "nearest" }));
  vi.advanceTimersByTime(1500); await settle();
  expect(rung()).toHaveLength(0);
});

it("compact tabs: the group chip rings, not the tab", async () => {
  await mount({ compact: true, sessionId: "a" });
  await shake();
  expect(document.querySelector('[data-group-chip="/p/alpha"]')!.hasAttribute("data-locate")).toBe(true);
  expect(document.querySelector('[data-tab-id="a2"]')!.hasAttribute("data-locate")).toBe(false);
});

it("setting off: nothing rings", async () => {
  saveShakeLocate(false);
  await mount({ sessionId: "a" });
  await shake();
  expect(rung()).toHaveLength(0);
  saveShakeLocate(true);
});

it("phone: no listener", async () => {
  window.matchMedia = ((q: string) => ({ matches: q.includes("40rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  await mount({ sessionId: "a" });
  await shake();
  expect(rung()).toHaveLength(0);
});

it("an open confirm dialog blocks the shake", async () => {
  await mount({ sessionId: "a" });
  createRoot(document.body.appendChild(document.createElement("div"))).render(ConfirmDialog, { open: true, title: "Delete?", description: "Sure", confirm: "Delete", onConfirm: () => {}, onCancel: () => {}, testId: "x" }); await settle();
  expect(document.querySelector('[data-testid="x-dialog"]')?.getAttribute("aria-modal")).toBe("true");
  await shake();
  expect(rung()).toHaveLength(0);
});

it("the shake follows the active tab right after it changed, and leaves no ring on the old one", async () => {
  await mount({ activeId: "a1" });
  await shake();
  expect(document.querySelector('[data-tab-id="a1"]')!.hasAttribute("data-locate")).toBe(true);
  await mount({ activeId: "b1" });
  vi.advanceTimersByTime(2500); await settle(); // cooldown
  await shake();
  expect(rung().map((e) => e.getAttribute("data-tab-id"))).toEqual(["b1"]);
});

it("ringLocate scrolls nearest, smooth unless reduced motion; the ring is static then", () => {
  const el = document.createElement("div");
  document.body.append(el);
  el.scrollIntoView = vi.fn();
  ringLocate(el);
  expect(el.scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest", inline: "nearest", behavior: "smooth" });
  window.matchMedia = ((q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  ringLocate(el);
  expect(el.scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest", inline: "nearest", behavior: "auto" });
  expect(el.hasAttribute("data-locate")).toBe(true);
});

it("the shake reveals a row hidden by a collapsed group or the search, rings it and keeps the focus", async () => {
  localStorage.setItem("claude-ui.collapsed", JSON.stringify(["/p/alpha"]));
  await mount({ sessionId: "a" });
  expect(document.querySelector('[data-session-id="a"]')).toBeNull();
  const input = document.createElement("input");
  document.body.append(input);
  input.focus();
  await shake();
  await act(async () => {});
  expect(document.querySelector('[data-session-id="a"]')!.hasAttribute("data-locate")).toBe(true);
  expect(document.activeElement).toBe(input);
});

it("a closed drawer (sidebar off screen) stays as it is: no expand, no ring", async () => {
  localStorage.setItem("claude-ui.collapsed", JSON.stringify(["/p/alpha"]));
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 300, right: -20, left: -320, top: 0, bottom: 800, height: 800, x: -320, y: 0, toJSON() {} });
  await mount({ sessionId: "a" });
  await shake();
  await act(async () => {});
  rect.mockRestore();
  expect(document.querySelector('[data-session-id="a"]')).toBeNull();
});
