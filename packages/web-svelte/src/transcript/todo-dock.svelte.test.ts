// @module-tag user-visible
import type { TodoItem } from "@claude-ui/protocol";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { showTodoDock } from "@web/todo-dock-logic.ts";
import TodoDock from "./todo-dock.svelte";

let apps: ReturnType<typeof mount>[] = [];
afterEach(() => {
  apps.forEach((a) => unmount(a));
  apps = [];
  document.body.innerHTML = "";
  localStorage.clear();
});

const items: TodoItem[] = [
  { content: "Inspect", status: "completed" },
  { content: "Change b", status: "in_progress", activeForm: "Changing b" },
  { content: "Test", status: "pending" },
];
const mountDock = (todos: TodoItem[]) => {
  const props = $state({ items: todos });
  apps.push(mount(TodoDock, { target: document.body, props }));
  flushSync();
  return props;
};
const toggle = () => document.querySelector<HTMLButtonElement>('[data-testid="todo-dock"] button')!;
const rows = () => [...document.querySelectorAll<HTMLElement>("[role=listitem]")];

describe("TodoDock", () => {
  it("shows progress and each item with its status as text; collapses to the header with the active todo as preview and expands again; a new TodoWrite state replaces the list and keeps the collapse state", async () => {
    const props = mountDock(items);
    expect(toggle().textContent).toContain("1 of 3 todos completed");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    // Status is announced as text, not only by the aria-hidden mark and strikethrough.
    expect(rows().map((r) => [r.dataset.status, r.textContent!.replace(/\s+/g, " ").trim()])).toEqual([
      ["completed", "Completed: Inspect"],
      ["in_progress", "In progress: Change b"],
      ["pending", "Pending: Test"],
    ]);
    // A share of the viewport on a phone, so a long list never pushes the prompt box out.
    const list = document.querySelector<HTMLElement>("[role=list]")!;
    expect(list.className).toMatch(/\boverflow-y-auto\b/);
    expect(list.className).toMatch(/max-h-\[min\([^\]]*dvh\)\]/);
    expect(list.className).toContain("overscroll-contain");
    expect(document.querySelector('[data-testid="todo-preview"]')).toBeNull();
    toggle().click();
    flushSync();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    // The closed panel leaves the DOM after its exit transition step.
    await vi.waitFor(() => expect(rows()).toHaveLength(0));
    expect(document.querySelector('[data-testid="todo-preview"]')?.textContent?.trim()).toBe("Change b");
    // Chevron down while open, up while collapsed (OpenCode).
    expect(toggle().querySelector("svg")!.getAttribute("class")).toContain("rotate-180");
    toggle().click();
    flushSync();
    expect(toggle().querySelector("svg")!.getAttribute("class")).not.toContain("rotate-180");
    expect(rows()).toHaveLength(3);
    toggle().click();
    flushSync();
    props.items = [
      { content: "Inspect", status: "completed" },
      { content: "Change b", status: "completed" },
      { content: "Test", status: "in_progress", activeForm: "Testing" },
    ];
    flushSync();
    expect(toggle().textContent).toContain("2 of 3 todos completed");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-testid="todo-preview"]')?.textContent?.trim()).toBe("Test");
  });

  it("keeps the collapsed state across a reload (per browser)", () => {
    mountDock(items);
    toggle().click();
    flushSync();
    apps.forEach((a) => unmount(a));
    apps = [];
    document.body.innerHTML = "";
    mountDock(items);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("showTodoDock", () => {
  it("shows while the session works or waits, with an unfinished item, and not behind a permission or question panel", () => {
    expect(showTodoDock("running", items, false)).toBe(true);
    expect(showTodoDock("needs_input", items, false)).toBe(true);
    expect(showTodoDock("idle", items, false)).toBe(false);
    expect(showTodoDock("running", items, true)).toBe(false);
    expect(showTodoDock("running", [{ content: "a", status: "completed" }], false)).toBe(false);
  });
});
