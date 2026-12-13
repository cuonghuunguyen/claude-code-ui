// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it } from "vitest";
import MarkdownToolbar from "./markdown-toolbar.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

function render(disabled = false) {
  const box = document.createElement("textarea");
  document.body.append(box);
  app = mount(MarkdownToolbar, { target: document.body, props: { input: box, disabled } });
  flushSync();
  const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
  return { box, byId };
}
const select = (box: HTMLTextAreaElement, text: string, a: number, b: number) => {
  box.value = text;
  box.focus();
  box.setSelectionRange(a, b);
};
const click = (el: HTMLElement) => {
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  el.dispatchEvent(down);
  expect(down.defaultPrevented).toBe(true);
  el.click();
  flushSync();
};

it("the toolbar has six labelled buttons with tooltips, one Tab stop; arrows move the stop and the focus", () => {
  const { byId } = render();
  const buttons = [...byId("markdown-toolbar").querySelectorAll("button")];
  expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["Bold", "Italic", "Inline code", "Code block", "Link", "Bullet list"]);
  expect(buttons[0]!.title).toContain("Ctrl+B");
  expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
  buttons[0]!.focus();
  buttons[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  flushSync();
  expect(document.activeElement).toBe(buttons[1]);
  expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1, -1, -1]);
  buttons[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
  flushSync();
  expect(document.activeElement).toBe(buttons[5]);
});

it("clicking Bold wraps the selection and keeps focus in the box; the input event follows", () => {
  const { byId, box } = render();
  let inputs = 0;
  box.addEventListener("input", () => inputs++);
  select(box, "hi", 0, 2);
  click(byId("format-bold"));
  expect(box.value).toBe("**hi**");
  expect(document.activeElement).toBe(box);
  expect(inputs).toBeGreaterThan(0);
  select(box, "hi", 0, 2);
  click(byId("format-bulletList"));
  expect(box.value).toBe("- hi");
});

it("disabled disables every button", () => {
  const { byId } = render(true);
  expect([...byId("markdown-toolbar").querySelectorAll("button")].every((b) => b.disabled)).toBe(true);
});
