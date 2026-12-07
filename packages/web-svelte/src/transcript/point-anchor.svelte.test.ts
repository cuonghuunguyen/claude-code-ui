// @module-tag user-visible
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import type { Discussion } from "@claude-ui/protocol";
import Host from "./point-anchor-host.svelte";

const highlights = new Map<string, unknown[]>();
let stop = () => {};
beforeEach(() => {
  highlights.clear();
  vi.useFakeTimers();
  vi.stubGlobal("CSS", { highlights: { set: (n: string, h: { ranges: Range[] }) => highlights.set(n, h.ranges), delete: (n: string) => highlights.delete(n) } });
  vi.stubGlobal("Highlight", class { ranges: Range[]; constructor(...r: Range[]) { this.ranges = r; } });
  Range.prototype.getBoundingClientRect = () => ({ left: 10, top: 100, right: 60, bottom: 120, width: 50, height: 20, x: 10, y: 100, toJSON() {} }) as DOMRect;
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});
function render(props: Record<string, unknown>) {
  const el = document.body.appendChild(document.createElement("div"));
  const app = mount(Host, { target: el, props: { request, onOpenPoint: vi.fn(), ...props } } as never);
  flushSync();
  stop = () => void unmount(app);
  return el;
}
const advance = (ms: number) => {
  vi.advanceTimersByTime(ms);
  flushSync();
};
const disc = (anchors: (string | undefined)[]): Discussion => ({ id: "d1", partId: "m:0", at: 1, title: "t", state: "active", points: anchors.map((q, i) => ({ id: `p${i}`, at: 1, sessionId: `s${i}`, title: "q", status: "open" as const, ...(q ? { anchor: { quote: q, prefix: "", suffix: "" } } : {}) })) });
const request = vi.fn(async () => ({}));

it("paints a Point's excerpt with the open highlight, and the panel says when an excerpt is gone", () => {
  const d = disc(["option A", "not in the reply"]);
  const el = render({ discussions: [d], panel: true });
  expect(highlights.get("cu-point")!).toHaveLength(1);
  expect((highlights.get("cu-point")![0] as Range).toString()).toBe("option A");
  const rows = el.querySelectorAll("li");
  expect(rows[0]!.textContent).not.toContain("Excerpt not found in this reply");
  expect(rows[1]!.textContent).toContain("Excerpt not found in this reply");
});

it("a selection inside a reply offers Discuss with the anchor; a selection elsewhere does not", () => {
  const onDiscuss = vi.fn();
  render({ title: "Reply title", selection: true, onDiscuss });
  const select = (node: Node, a: number, b: number) => {
    const r = document.createRange();
    r.setStart(node, a);
    r.setEnd(node, b);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
    document.dispatchEvent(new Event("selectionchange"));
    advance(150);
  };
  select(document.getElementById("elsewhere")!.firstChild!, 0, 5);
  expect(document.querySelector('[data-testid="discuss-selection"]')).toBeNull();
  select(document.querySelector("p")!.firstChild!, 4, 12);
  const b = document.querySelector<HTMLElement>('[data-testid="discuss-selection"]')!;
  expect(b.textContent).toContain("Discuss");
  b.click();
  flushSync();
  expect(onDiscuss).toHaveBeenCalledWith("s", { partId: "m:0", title: "Reply title", anchor: { quote: "option A", prefix: "Use ", suffix: " for the cache." } });
});

it("a hover card closes on Escape and stays closed while the pointer rests on that highlight, and closes when the pointer leaves the reply", () => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: /hover: hover|pointer: fine/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));
  const d = disc(["option A"]);
  Range.prototype.getClientRects = () => [{ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }] as unknown as DOMRectList;
  const el = render({ discussions: [d] });
  const wrap = el.querySelector<HTMLElement>("[data-discuss-part]")!;
  const move = () => {
    wrap.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 10, clientY: 10 }));
    advance(400);
  };
  const card = () => document.querySelector('[data-testid="outcome-popover"]');
  move();
  expect(card()).not.toBeNull();
  // A hover must not take the keyboard focus from where the user is typing.
  expect(card()!.contains(document.activeElement)).toBe(false);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  flushSync();
  expect(card()).toBeNull();
  move();
  expect(card()).toBeNull();
  // Leaving the highlight clears the Escape: hovering it again opens the card, leaving the reply closes it.
  wrap.dispatchEvent(new MouseEvent("pointerleave"));
  move();
  expect(card()).not.toBeNull();
  wrap.dispatchEvent(new MouseEvent("pointerleave"));
  advance(200);
  expect(card()).toBeNull();
});

it("a hover card left open in a hidden tab closes on Escape without taking the Escape from the shown tab", { tags: ["regression"] }, () => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: /hover: hover|pointer: fine/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));
  Range.prototype.getClientRects = () => [{ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }] as unknown as DOMRectList;
  // Spec-like checkVisibility: false when the element or an ancestor is display: none.
  (Element.prototype as unknown as { checkVisibility: () => boolean }).checkVisibility = function (this: Element) { for (let n: Element | null = this; n; n = n.parentElement) if ((n as HTMLElement).style?.display === "none") return false; return true; };
  const el = render({ discussions: [disc(["option A"])] });
  el.querySelector("[data-discuss-part]")!.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 10, clientY: 10 }));
  advance(400);
  const card = () => document.querySelector<HTMLElement>('[data-testid="outcome-popover"]');
  expect(card()).not.toBeNull();
  // The user switched tabs by keyboard: the tab is display: none (the card is portaled to body, outside it).
  el.style.display = "none";
  const shown = vi.fn();
  window.addEventListener("keydown", shown);
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  window.removeEventListener("keydown", shown);
  flushSync();
  expect(shown).toHaveBeenCalledTimes(1);
  expect(card()).toBeNull();
  delete (Element.prototype as unknown as { checkVisibility?: unknown }).checkVisibility;
});
