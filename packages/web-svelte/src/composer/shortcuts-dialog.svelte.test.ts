// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetAll, specOf } from "@web/keymap.ts";
import ShortcutsDialog from "./shortcuts-dialog.svelte";

let app: ReturnType<typeof mount>;
const onClose = vi.fn();
let props = $state<{ open: boolean; onClose: () => void; edit?: string }>({ open: true, onClose });

const settle = async (ms = 0) => {
  await new Promise((r) => setTimeout(r, ms));
  flushSync();
  await Promise.resolve();
  flushSync();
};

beforeEach(async () => {
  localStorage.clear();
  resetAll();
  onClose.mockClear();
  props.open = true;
  props.edit = undefined;
  app = mount(ShortcutsDialog, { target: document.body, props });
  await settle();
});
afterEach(() => {
  unmount(app);
  document.body.innerHTML = "";
});

const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = async (id: string) => (q(id)!.click(), await settle());
const press = async (init: KeyboardEventInit & { key: string }) => {
  window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  await settle();
};
const text = () => q("shortcuts-dialog")!.textContent ?? "";
const typeFilter = async (v: string) => {
  const filter = q("shortcuts-filter") as HTMLInputElement;
  filter.value = v;
  filter.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};

it("lists the groups with the prompt box and fixed keys read-only", () => {
  const headings = [...document.querySelectorAll("h3")].map((h) => h.textContent);
  expect(headings).toEqual(["General", "Tabs", "Panels", "Session", "Prefix key", "In the prompt box", "Fixed"]);
  expect(q("shortcut-row-sidebar.toggle")!.textContent).toContain("Toggle sidebar");
  expect(text()).toContain("bold");
  expect(q("shortcut-row-sidebar.toggle")!.querySelector("kbd")!.textContent?.replace(/\s+/g, "")).toBe("CtrlB");
});

it("the filter matches a title or a key", async () => {
  await typeFilter("term");
  expect(q("shortcut-row-terminal.toggle")).not.toBeNull();
  expect(q("shortcut-row-terminal.new")).not.toBeNull();
  expect(q("shortcut-row-sidebar.toggle")).toBeNull();
  await typeFilter("alt+3");
  expect(q("shortcut-row-tab.goto3")).not.toBeNull();
  expect(q("shortcut-row-tab.goto4")).toBeNull();
});

it("recording a new combo saves the override; Reset restores the default", async () => {
  await click("shortcut-edit-sidebar.toggle");
  expect(q("shortcut-recording")).not.toBeNull();
  await press({ key: "b", code: "KeyB", ctrlKey: true, altKey: true });
  expect(q("shortcut-recording")).toBeNull();
  expect(specOf("sidebar.toggle", false)).toBe("mod+alt+b");
  expect(q("shortcut-row-sidebar.toggle")!.querySelector("kbd")!.textContent?.replace(/\s+/g, "")).toBe("CtrlAltB");
  await click("shortcut-reset-sidebar.toggle");
  expect(specOf("sidebar.toggle", false)).toBe("mod+b");
  expect(q("shortcut-reset-sidebar.toggle")).toBeNull();
});

it("Esc cancels the recorder without closing the dialog; Backspace removes the binding", async () => {
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "Escape" });
  expect(q("shortcut-recording")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(specOf("sidebar.toggle", false)).toBe("mod+b");
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "Backspace" });
  expect(specOf("sidebar.toggle", false)).toBeUndefined();
  expect(q("shortcut-row-sidebar.toggle")!.textContent).toContain("Not set");
});

it("a combo used elsewhere asks Replace or Cancel", async () => {
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "p", code: "KeyP", ctrlKey: true });
  expect(q("shortcut-conflict")!.textContent).toContain("Already used by Open file");
  expect(specOf("sidebar.toggle", false)).toBe("mod+b");
  await click("shortcut-cancel");
  expect(specOf("sidebar.toggle", false)).toBe("mod+b");
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "p", code: "KeyP", ctrlKey: true });
  await click("shortcut-replace");
  expect(specOf("sidebar.toggle", false)).toBe("mod+p");
  expect(specOf("file.open", false)).toBeUndefined();
});

it("a browser-reserved combo and a plain key are rejected with a message", async () => {
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "t", code: "KeyT", ctrlKey: true });
  expect(q("shortcut-error")!.textContent).toBe("The browser keeps this shortcut");
  await press({ key: "x", code: "KeyX" });
  expect(q("shortcut-error")!.textContent).toMatch(/Ctrl, Cmd or Alt/);
  expect(specOf("sidebar.toggle", false)).toBe("mod+b");
});

it("an AltGr press (Ctrl+Alt typing a character) is refused with a message, so typing @ stays typing", async () => {
  await click("shortcut-edit-tab.close");
  await press({ key: "@", code: "KeyQ", ctrlKey: true, altKey: true });
  expect(q("shortcut-error")!.textContent).toBe("Ctrl+Alt is AltGr on this keyboard and types “@” with this key, so the shortcut would block typing it. Pick another key.");
  expect(q("shortcut-recording")).not.toBeNull();
  expect(specOf("tab.close", false)).toBe("mod+alt+w");
});

it("a dead key is refused with a message", async () => {
  await click("shortcut-edit-tab.close");
  await press({ key: "Dead", code: "Equal", ctrlKey: true });
  expect(q("shortcut-error")!.textContent).toBe("This is a dead key: it starts an accented letter. Pick another key.");
  expect(specOf("tab.close", false)).toBe("mod+alt+w");
});

it("Reset all restores every default", async () => {
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "b", code: "KeyB", ctrlKey: true, altKey: true });
  await click("shortcuts-reset-all");
  expect(specOf("sidebar.toggle", false)).toBe("mod+b");
});

it("the focus stays inside the dialog when it opens, and no edit or reset moves it to the filter", async () => {
  await settle(20);
  expect(q("shortcuts-dialog")!.contains(document.activeElement)).toBe(true);
  q("shortcut-edit-sidebar.toggle")!.focus();
  await click("shortcut-edit-sidebar.toggle");
  await settle(20);
  expect(document.activeElement).not.toBe(q("shortcuts-filter"));
  await press({ key: "b", code: "KeyB", ctrlKey: true, altKey: true });
  await settle(20);
  expect(document.activeElement).not.toBe(q("shortcuts-filter"));
});

it("the filter text is cleared when the dialog closes", async () => {
  await typeFilter("term");
  expect(q("shortcut-row-sidebar.toggle")).toBeNull();
  props.open = false;
  await settle();
  props.open = true;
  await settle();
  expect((q("shortcuts-filter") as HTMLInputElement).value).toBe("");
  expect(q("shortcut-row-sidebar.toggle")).not.toBeNull();
});

const focusClick = async (id: string) => (q(id)!.focus(), await click(id));

it("after Reset the focus is on the row's Edit button, not the page", async () => {
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "b", code: "KeyB", ctrlKey: true, altKey: true });
  await focusClick("shortcut-reset-sidebar.toggle");
  expect(document.activeElement).toBe(q("shortcut-edit-sidebar.toggle"));
});

it("after Replace or Cancel the focus is on the row's Edit button", async () => {
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "p", code: "KeyP", ctrlKey: true });
  await focusClick("shortcut-cancel");
  expect(document.activeElement).toBe(q("shortcut-edit-sidebar.toggle"));
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "p", code: "KeyP", ctrlKey: true });
  await focusClick("shortcut-replace");
  expect(document.activeElement).toBe(q("shortcut-edit-sidebar.toggle"));
});

it("after Reset hides the row (the filter no longer matches) the focus is on the filter", async () => {
  await click("shortcut-edit-sidebar.toggle");
  await press({ key: "b", code: "KeyB", ctrlKey: true, altKey: true });
  await typeFilter("alt+b");
  await focusClick("shortcut-reset-sidebar.toggle");
  expect(q("shortcut-row-sidebar.toggle")).toBeNull();
  expect(document.activeElement).toBe(q("shortcuts-filter"));
});

it("edit opens recording on that command's row and focuses its Edit button", async () => {
  unmount(app);
  document.body.innerHTML = "";
  props.edit = "focus.open";
  app = mount(ShortcutsDialog, { target: document.body, props });
  // The dialog focuses the Edit button one task after the mount's effects; on a loaded machine those effects run late: wait for the focus, not for a fixed time.
  await vi.waitFor(() => expect(document.activeElement).toBe(q("shortcut-edit-focus.open")), { timeout: 5000 });
  expect(q("shortcut-row-focus.open")!.querySelector('[data-testid="shortcut-recording"]')).not.toBeNull();
  await press({ key: "o", code: "KeyO", ctrlKey: true, altKey: true });
  expect(specOf("focus.open")).toBe("mod+alt+o");
});

it("GH-722: the 1.3.0 git, file and account commands show Not set", () => {
  expect(q("shortcut-row-git.rollback")!.textContent).toContain("Rollback");
  expect(q("shortcut-row-git.rollback")!.textContent).toContain("Not set");
  expect(q("shortcut-row-account.switch")!.textContent).toContain("Not set");
});
