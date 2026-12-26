// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { QueuedPrompt } from "@claude-ui/protocol";
import QueueChips from "./queue-chips.svelte";
import type { Held } from "./queue-chips.types.ts";

let cleanup = () => {};
afterEach(() => cleanup());

const item = (id: string, text: string, imageCount = 0): QueuedPrompt => ({ id, text, imageCount });
const noop = () => {};

function render(props: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement("div"));
  const app = mount(QueueChips, { target, props: props as never });
  flushSync();
  cleanup = () => (unmount(app), target.remove());
  return target;
}
const click = (el: Element | null | undefined) => (flushSync(() => (el as HTMLElement).click()), undefined);

it("lists the messages with a count, an image badge and three labelled buttons per row", () => {
  const el = render({ items: [item("a", "first message"), item("b", "with pics", 2)], onSendNow: noop, onEdit: noop, onDelete: noop });
  const section = el.querySelector('section[aria-label="Queued messages"]')!;
  expect(section.textContent).toContain("Queued · 2");
  const rows = section.querySelectorAll("li");
  expect(rows).toHaveLength(2);
  expect(rows[0]!.textContent).toContain("first message");
  expect(rows[1]!.textContent).toContain("+2 images");
  expect(rows[0]!.querySelector('[aria-label="Send now: first message"]')).not.toBeNull();
  expect(rows[0]!.querySelector('[aria-label="Edit: first message"]')).not.toBeNull();
  expect(rows[0]!.querySelector('[aria-label="Delete: first message"]')).not.toBeNull();
});

it("buttons call back with the item id", () => {
  const onSendNow = vi.fn();
  const onEdit = vi.fn();
  const onDelete = vi.fn();
  const el = render({ items: [item("a", "one"), item("b", "two")], onSendNow, onEdit, onDelete });
  click(el.querySelector('[aria-label="Send now: two"]'));
  click(el.querySelector('[aria-label="Edit: one"]'));
  click(el.querySelector('[aria-label="Delete: two"]'));
  expect(onSendNow).toHaveBeenCalledWith("b");
  expect(onEdit).toHaveBeenCalledWith("a");
  expect(onDelete).toHaveBeenCalledWith("b");
});

it("shows why the queue is paused", () => {
  const at = new Date(2026, 0, 2, 14, 5).getTime();
  const held = (h: Held | undefined) => {
    const el = render({ items: [item("a", "x")], held: h, onSendNow: noop, onEdit: noop, onDelete: noop });
    const t = el.querySelector('[data-testid="queue-held"]')?.textContent ?? null;
    cleanup();
    return t;
  };
  expect(held(undefined)).toBeNull();
  expect(held({ reason: "usage_limit", until: at })).toMatch(/^Paused until .*(14:05|2:05).* \(usage limit\)$/);
  expect(held({ reason: "usage_limit" })).toBe("Paused until you send a message (usage limit)");
  expect(held({ reason: "not_live" })).toBe("Paused: the session stopped with an error");
});

it("after Delete focus moves to the same button of the next row, else the previous row, else onEmpty; an empty queue renders nothing", () => {
  const onEmpty = vi.fn();
  const props = $state({ items: [item("a", "one"), item("b", "two"), item("c", "three")] });
  const el = render({
    get items() {
      return props.items;
    },
    onSendNow: noop,
    onEdit: noop,
    onDelete: (id: string) => (props.items = props.items.filter((i) => i.id !== id)),
    onEmpty,
  });
  click(el.querySelector('[aria-label="Delete: two"]'));
  expect(document.activeElement).toBe(el.querySelector('[aria-label="Delete: three"]'));
  click(el.querySelector('[aria-label="Delete: three"]'));
  expect(document.activeElement).toBe(el.querySelector('[aria-label="Delete: one"]'));
  click(el.querySelector('[aria-label="Delete: one"]'));
  expect(onEmpty).toHaveBeenCalled();
  expect(el.querySelector("section")).toBeNull();
});

it("touch targets are 44px (size-11) below md and on coarse pointers; rows truncate", () => {
  const el = render({ items: [item("a", "x".repeat(300))], onSendNow: noop, onEdit: noop, onDelete: noop });
  const b = el.querySelector("li button")!;
  expect(b.className).toContain("pointer-coarse:size-11");
  expect(b.className).toContain("max-md:size-11");
  expect(el.querySelector("li .truncate")!.getAttribute("title")).toBe("x".repeat(300));
});

it("a bash item shows !; labels start with ! ", () => {
  const el = render({ items: [{ ...item("a", "ls -la"), bash: true }, item("b", "prose")], onSendNow: noop, onEdit: noop, onDelete: noop });
  const [bashRow, promptRow] = [...el.querySelectorAll("li")];
  expect(bashRow!.textContent).toMatch(/^\s*!\s*ls -la/);
  expect(bashRow!.querySelector('[aria-label="Send now: ! ls -la"]')).not.toBeNull();
  expect(promptRow!.textContent).not.toContain("!");
});

it("bashWait disables Send now of bash rows only, with the reason as title; click does nothing", () => {
  const onSendNow = vi.fn();
  const el = render({ items: [{ ...item("a", "ls"), bash: true }, item("b", "prose")], bashWait: "Runs when the turn ends", onSendNow, onEdit: noop, onDelete: noop });
  const bash = el.querySelector('[aria-label="Send now: ! ls"]')!;
  expect(bash.getAttribute("aria-disabled")).toBe("true");
  expect(bash.getAttribute("title")).toBe("Runs when the turn ends");
  click(bash);
  expect(onSendNow).not.toHaveBeenCalled();
  const prompt = el.querySelector('[aria-label="Send now: prose"]')!;
  expect(prompt.getAttribute("aria-disabled")).toBeNull();
  click(prompt);
  expect(onSendNow).toHaveBeenCalledWith("b");
});

it("a failed bash item shows why it did not run", () => {
  const el = render({ items: [{ ...item("a", "ls"), bash: true, error: "outside the allowlisted roots: /x" }, item("b", "ok")], onSendNow: noop, onEdit: noop, onDelete: noop });
  const rows = el.querySelectorAll("li");
  expect(rows[0]!.textContent).toContain("Not run: outside the allowlisted roots: /x");
  expect(rows[1]!.textContent).not.toContain("Not run");
});

it("a refused message shows why it was not sent", { tags: ["regression"] }, () => {
  const el = render({ items: [{ ...item("a", "hi"), error: "Codex is not signed in." }], onSendNow: noop, onEdit: noop, onDelete: noop });
  expect(el.querySelector('li [role="alert"]')!.textContent).toBe("Not sent: Codex is not signed in.");
});

it("a queued message with a pasted block shows '[Pasted text +K lines]', not the tags", () => {
  const text = 'go\n\n<pasted_content id="9f3a">\na\nb\nc\nd\n</pasted_content id="9f3a">\n';
  const el = render({ items: [item("a", text)], onSendNow: noop, onEdit: noop, onDelete: noop });
  expect(el.textContent).toContain("go[Pasted text +3 lines]");
  expect(el.innerHTML).not.toContain("pasted_content");
});

it("a brief item shows its label, no Edit, no Send now, and a named Delete", () => {
  const el = render({ items: [{ ...item("a", '<claude-ui-brief part="m:0"/>\nlong prompt'), brief: true }], onSendNow: noop, onEdit: noop, onDelete: noop });
  const row = el.querySelector("li")!;
  expect(row.textContent).toContain("Brief for your mark");
  expect(row.textContent).not.toContain("long prompt");
  expect(row.querySelector('[data-action="edit"]')).toBeNull();
  expect(row.querySelector('[data-action="send"]')).toBeNull();
  expect(row.querySelector('[aria-label="Delete queued brief"]')).not.toBeNull();
});
