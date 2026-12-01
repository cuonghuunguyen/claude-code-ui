// @module-tag user-visible
// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
import { DiscussButton, DiscussionPanel, DraftPointBody, PointFooter } from "./discussion-panel.tsx";
import { foldedTag, questionOf } from "./discussions.ts";

let unmount = () => {};
afterEach(() => unmount());
async function render(ui: React.ReactElement) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(ui));
  unmount = () => (root.unmount(), el.remove());
  return el;
}
const click = (el: Element | null | undefined) => act(async () => void (el as HTMLElement).click());
const buttonNamed = (el: Element, re: RegExp) => [...el.querySelectorAll("button")].find((b) => re.test(b.textContent ?? "") || re.test(b.getAttribute("aria-label") ?? ""));
const typeInto = (t: HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(t, value);
    t.dispatchEvent(new Event("input", { bubbles: true }));
  });
const point = (extra: Partial<DiscussionPoint> = {}): DiscussionPoint => ({ id: "p1", at: 1, sessionId: "a1", title: "Why A?", status: "open", ...extra });
const disc = (points: DiscussionPoint[], extra: Partial<Discussion> = {}): Discussion => ({ id: "d1", partId: "m1:0", at: 1, title: "Reply", state: "active", points, ...extra });
const panel = (d: Discussion, request = vi.fn(async () => ({})), onOpenPoint = vi.fn()) => <DiscussionPanel discussion={d} request={request} onOpenPoint={onOpenPoint} />;

it("the Discuss button starts a Discussion; with Points it only goes to the panel", async () => {
  const onStart = vi.fn();
  const onGo = vi.fn();
  const el = await render(<DiscussButton partId="m1:0" points={0} onStart={onStart} onGo={onGo} />);
  await click(el.querySelector("button"));
  expect(onStart).toHaveBeenCalledTimes(1);
  unmount();
  const el2 = await render(<DiscussButton partId="m1:0" points={2} onStart={onStart} onGo={onGo} />);
  expect(el2.querySelector("button")!.textContent).toContain("Discussion: 2 points, go to the panel");
  await click(el2.querySelector("button"));
  expect(onGo).toHaveBeenCalledTimes(1);
  expect(onStart).toHaveBeenCalledTimes(1);
});

it("the panel is a named group with one row per Point: status text, outcome, writing state and failure reason", async () => {
  const d = disc([point({ status: "done", outcome: "Use A." }), point({ id: "p2", status: "summarizing" }), point({ id: "p3", status: "failed", error: "The session closed" }), point({ id: "p4", status: "skipped", anchor: { quote: "the quote", prefix: "", suffix: "" } })]);
  const el = await render(panel(d));
  const group = el.querySelector('[role="group"]')!;
  expect(group.getAttribute("aria-labelledby")).toBeTruthy();
  expect(group.textContent).toContain("Discussion · 4 points");
  const rows = el.querySelectorAll("li");
  expect(rows).toHaveLength(4);
  expect(rows[0]!.textContent).toContain("Use A.");
  expect(rows[0]!.textContent).toContain("Outcome ready");
  expect(rows[1]!.textContent).toContain("Writing outcome…");
  expect(rows[2]!.textContent).toContain("Discussion failed: The session closed");
  expect(rows[3]!.textContent).toContain("“the quote”");
  expect(rows[3]!.textContent).toContain("Skipped");
});

it("Done, Skip, Open and a confirmed Delete send their requests for the Point", async () => {
  const request = vi.fn(async () => ({}));
  const onOpenPoint = vi.fn();
  const el = await render(panel(disc([point()]), request, onOpenPoint));
  await click(buttonNamed(el, /^Done$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.done", id: "d1", pointId: "p1" });
  await click(buttonNamed(el, /^Skip$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.skip", id: "d1", pointId: "p1", skipped: true });
  await click(buttonNamed(el, /Open discussion/));
  expect(onOpenPoint).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }));
  await click(buttonNamed(el, /Delete point 1/));
  expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ type: "discussion.deletePoint" }));
  expect(el.textContent).toContain("Delete this point and its discussion?");
  await click(buttonNamed(el, /^Delete$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.deletePoint", id: "d1", pointId: "p1" });
});

it("a done Point offers Regenerate and an editable outcome that is saved with discussion.outcome", async () => {
  const request = vi.fn(async () => ({}));
  const el = await render(panel(disc([point({ status: "done", outcome: "Use A." })]), request));
  expect(buttonNamed(el, /^Regenerate$/)).toBeDefined();
  await click(buttonNamed(el, /Edit outcome/));
  const area = el.querySelector("textarea")!;
  expect(area.getAttribute("aria-label")).toBe("Outcome of point 1");
  await typeInto(area, "Use B.");
  await click(buttonNamed(el, /^Save$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.outcome", id: "d1", pointId: "p1", outcome: "Use B." });
});

it("after a send an edited outcome shows the badge", async () => {
  const d = disc([point({ status: "done", outcome: "New", sentOutcome: "Old" })], { state: "sent", sentAt: 1_700_000_000_000 });
  const el = await render(panel(d));
  expect(el.textContent).toContain("Edited since sent");
  expect(el.textContent).toContain("Sent ");
});

it("a draft Point sends its first question on Enter and shows the failure", async () => {
  const onSend = vi.fn().mockRejectedValueOnce(new Error("aside_unavailable")).mockResolvedValue(undefined);
  const el = await render(<DraftPointBody onSend={onSend} />);
  const area = el.querySelector("textarea")!;
  expect(el.textContent).toContain("The outcome goes to the main chat when you end the discussion.");
  expect(buttonNamed(el, /^Ask$/)!.hasAttribute("disabled")).toBe(true);
  await typeInto(area, "why A?");
  await click(buttonNamed(el, /^Ask$/));
  expect(onSend).toHaveBeenCalledWith("why A?");
  expect(el.querySelector('[role="alert"]')!.textContent).toBe("aside_unavailable");
});

it("the Point popup footer: Done writes the outcome, the outcome card shows with Regenerate", async () => {
  const request = vi.fn(async () => ({}));
  const el = await render(<PointFooter discussion={disc([point()])} point={point()} request={request} />);
  await click(buttonNamed(el, /^Done$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.done", id: "d1", pointId: "p1" });
  unmount();
  const done = point({ status: "done", outcome: "Use A." });
  const el2 = await render(<PointFooter discussion={disc([done])} point={done} request={request} />);
  expect(el2.textContent).toContain("Use A.");
  expect(buttonNamed(el2, /^Regenerate$/)).toBeDefined();
});

it("tags fold and the Point's first prompt shows only the question", () => {
  expect(foldedTag('<claude-ui-outcome point="p1"/>\nx')).toBe("outcome");
  expect(foldedTag('<claude-ui-brief part="m:0"/>')).toBe("brief");
  expect(foldedTag('<claude-ui-discussion id="d" points="2"/>\nx')).toBe("discussion");
  expect(foldedTag("hello")).toBeUndefined();
  expect(questionOf('<claude-ui-point id="p1"/>\nSide discussion about this part of your reply:\n"""\nq\n"""\nThe user\'s question:\nwhy A?')).toBe("why A?");
  expect(questionOf("plain")).toBe("plain");
});
