// @module-tag user-visible
// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Discussion } from "@claude-ui/protocol";
import { DiscussionPanel } from "./discussion-panel.tsx";
import { DiscussSelection, PointAnchor } from "./point-anchor.tsx";

const highlights = new Map<string, unknown[]>();
let unmount = () => {};
beforeEach(() => {
  highlights.clear();
  vi.useFakeTimers();
  vi.stubGlobal("CSS", { highlights: { set: (n: string, h: { ranges: Range[] }) => highlights.set(n, h.ranges), delete: (n: string) => highlights.delete(n) } });
  vi.stubGlobal("Highlight", class { ranges: Range[]; constructor(...r: Range[]) { this.ranges = r; } });
  Range.prototype.getBoundingClientRect = () => ({ left: 10, top: 100, right: 60, bottom: 120, width: 50, height: 20, x: 10, y: 100, toJSON() {} }) as DOMRect;
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});
async function render(ui: React.ReactElement) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(ui));
  unmount = () => (root.unmount(), el.remove());
  return el;
}
const disc = (anchors: (string | undefined)[]): Discussion => ({ id: "d1", partId: "m:0", at: 1, title: "t", state: "active", points: anchors.map((q, i) => ({ id: `p${i}`, at: 1, sessionId: `s${i}`, title: "q", status: "open" as const, ...(q ? { anchor: { quote: q, prefix: "", suffix: "" } } : {}) })) });
const request = vi.fn(async () => ({}));

it("paints a Point's excerpt with the open highlight, and the panel says when an excerpt is gone", async () => {
  const d = disc(["option A", "not in the reply"]);
  const el = await render(
    <>
      <PointAnchor ownerId="s" partId="m:0" title="T" discussions={[d]} request={request} onOpenPoint={vi.fn()}>
        <div data-testid="assistant-text"><p>Use option A for the cache.</p></div>
      </PointAnchor>
      <DiscussionPanel discussion={d} request={request} onOpenPoint={vi.fn()} />
    </>,
  );
  expect(highlights.get("cu-point")!).toHaveLength(1);
  expect((highlights.get("cu-point")![0] as Range).toString()).toBe("option A");
  const rows = el.querySelectorAll("li");
  expect(rows[0]!.textContent).not.toContain("Excerpt not found in this reply");
  expect(rows[1]!.textContent).toContain("Excerpt not found in this reply");
});

it("a selection inside a reply offers Discuss with the anchor; a selection elsewhere does not", async () => {
  const onDiscuss = vi.fn();
  await render(
    <>
      <PointAnchor ownerId="s" partId="m:0" title="Reply title" request={request} onOpenPoint={vi.fn()}>
        <div data-testid="assistant-text"><p>Use option A for the cache.</p></div>
      </PointAnchor>
      <p id="elsewhere">Plain text</p>
      <DiscussSelection onDiscuss={onDiscuss} />
    </>,
  );
  const select = (node: Node, a: number, b: number) => {
    const r = document.createRange();
    r.setStart(node, a);
    r.setEnd(node, b);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
    act(() => (document.dispatchEvent(new Event("selectionchange")), void vi.advanceTimersByTime(150)));
  };
  select(document.getElementById("elsewhere")!.firstChild!, 0, 5);
  expect(document.querySelector('[data-testid="discuss-selection"]')).toBeNull();
  select(document.querySelector("p")!.firstChild!, 4, 12);
  const b = document.querySelector<HTMLElement>('[data-testid="discuss-selection"]')!;
  expect(b.textContent).toContain("Discuss");
  act(() => b.click());
  expect(onDiscuss).toHaveBeenCalledWith("s", { partId: "m:0", title: "Reply title", anchor: { quote: "option A", prefix: "Use ", suffix: " for the cache." } });
});

it("a hover card closes on Escape and stays closed while the pointer rests on that highlight, and closes when the pointer leaves the reply", { tags: ["regression"] }, async () => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: /hover: hover|pointer: fine/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));
  const d = disc(["option A"]);
  Range.prototype.getClientRects = () => [{ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }] as unknown as DOMRectList;
  const el = await render(
    <PointAnchor ownerId="s" partId="m:0" title="T" discussions={[d]} request={request} onOpenPoint={vi.fn()}>
      <div data-testid="assistant-text"><p>Use option A for the cache.</p></div>
    </PointAnchor>,
  );
  const wrap = el.querySelector<HTMLElement>("[data-discuss-part]")!;
  const move = () => act(() => (wrap.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 10, clientY: 10 })), void vi.advanceTimersByTime(400)));
  const card = () => document.querySelector('[data-testid="outcome-popover"]');
  await move();
  expect(card()).not.toBeNull();
  // A hover must not take the keyboard focus from where the user is typing.
  expect(card()!.contains(document.activeElement)).toBe(false);
  act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(card()).toBeNull();
  await move();
  expect(card()).toBeNull();
  // Leaving the highlight clears the Escape: hovering it again opens the card, leaving the reply closes it.
  act(() => void wrap.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })));
  await move();
  expect(card()).not.toBeNull();
  act(() => (wrap.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })), void vi.advanceTimersByTime(200)));
  expect(card()).toBeNull();
});
