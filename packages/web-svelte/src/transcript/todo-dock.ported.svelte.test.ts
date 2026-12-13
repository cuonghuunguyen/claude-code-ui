// @module-tag user-visible
// Ported from packages/web/src/todo-dock.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, collapse, createRoot, settle } from "@/lib/test-root.svelte.ts";
import type { TodoItem } from "@claude-ui/protocol";
import { afterEach, describe, expect, it } from "vitest";
import TodoDock from "./todo-dock.svelte";
import { showTodoDock } from "@web/todo-dock-logic.ts";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => (act(() => root.render(null)), localStorage.clear()));

const items: TodoItem[] = [
  { content: "Inspect", status: "completed" },
  { content: "Change b", status: "in_progress", activeForm: "Changing b" },
  { content: "Test", status: "pending" },
];
const render = (todos: TodoItem[]) => act(async () => root.render(TodoDock, { items: todos }));
const toggle = () => el.querySelector<HTMLButtonElement>('[data-testid="todo-dock"] button')!;

describe("TodoDock", () => {
  it("shows progress and each item by its content, the in-progress one too (OpenCode); the list scrolls inside a bounded height; collapses to the header with the active todo as preview and expands again; updates live: a new TodoWrite state replaces the list and keeps the collapse state", async () => {
    await render(items);
    expect(toggle().textContent).toContain("1 of 3 todos completed");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    const rows = [...el.querySelectorAll<HTMLElement>("[role=listitem]")];
    // Status is announced as text, not only by the aria-hidden mark and strikethrough.
    expect(rows.map((r) => [r.dataset.status, collapse(r.textContent)])).toEqual([
      ["completed", "Completed: Inspect"],
      ["in_progress", "In progress: Change b"],
      ["pending", "Pending: Test"],
    ]);
    // A share of the viewport on a phone, so a long list never pushes the prompt box out.
    const list = el.querySelector<HTMLElement>("[role=list]")!;
    expect(list.className).toMatch(/\boverflow-y-auto\b/);
    expect(list.className).toMatch(/max-h-\[min\([^\]]*dvh\)\]/);
    expect(list.className).toContain("overscroll-contain");
    expect(el.querySelector('[data-testid="todo-preview"]')).toBeNull();
    toggle().click(); await settle();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    // bits-ui keeps the content until its close animation is over (a timer in jsdom).
    await new Promise((r) => setTimeout(r, 50));
    expect(el.querySelector("[role=listitem]")).toBeNull();
    expect(el.querySelector('[data-testid="todo-preview"]')?.textContent).toBe("Change b");
    // Chevron down while open, up while collapsed (OpenCode).
    expect(toggle().querySelector("svg")!.getAttribute("class")).toContain("rotate-180");
    toggle().click(); await settle();
    expect(toggle().querySelector("svg")!.getAttribute("class")).not.toContain("rotate-180");
    expect(el.querySelectorAll("[role=listitem]")).toHaveLength(3);
    toggle().click(); await settle();
    await render([
      { content: "Inspect", status: "completed" },
      { content: "Change b", status: "completed" },
      { content: "Test", status: "in_progress", activeForm: "Testing" },
    ]);
    expect(toggle().textContent).toContain("2 of 3 todos completed");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(el.querySelector('[data-testid="todo-preview"]')?.textContent).toBe("Test");
  });

  
});

describe("showTodoDock", () => {
  it("only while the turn is live and not blocked, with a list that is not all done (OpenCode)", () => {
    const done: TodoItem[] = [{ content: "a", status: "completed" }];
    expect(showTodoDock("running", items, false)).toBe(true);
    expect(showTodoDock("needs_input", items, false)).toBe(true);
    // A permission or question panel is open: OpenCode hides the composer region, dock included.
    expect(showTodoDock("needs_input", items, true)).toBe(false);
    expect(showTodoDock("running", items, true)).toBe(false);
    expect(showTodoDock("idle", items, false)).toBe(false);
    expect(showTodoDock("running", [], false)).toBe(false);
    expect(showTodoDock("running", done, false)).toBe(false);
  });
});
