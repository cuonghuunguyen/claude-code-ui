// @module-tag user-visible
// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
import { DiscussButton } from "./discuss-button.tsx";
import { DiscussionBanner, DiscussionPanel, DiscussionRow, DraftPointBody, PointFooter, SwitchDiscussionDialog } from "./discussion-panel.tsx";
import { canSendOutcomes, carriedOf, discussionsOfPart, editedSinceSent, foldedTag, openDiscussion, outcomeStale, questionOf, setPointStale, bannerDiscussions } from "./discussions.ts";
import { QueueChips } from "./queue-chips.tsx";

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
  expect(el2.querySelector("button")!.textContent).toContain("Go to the discussion panel");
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
  expect(rows[2]!.textContent).toContain("Failed: The session closed");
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

it("Send update shows only after an edit since sent and sends discussion.update", async () => {
  const request = vi.fn(async () => ({}));
  const fresh = disc([point({ status: "done", outcome: "Same", sentOutcome: "Same" })], { state: "sent", sentAt: 1 });
  const el = await render(panel(fresh, request));
  expect(buttonNamed(el, /^Send update$/)).toBeUndefined();
  // Nothing left to send: the panel folds to its header (the announce row lists the outcomes); Show points unfolds it.
  expect(el.textContent).not.toContain("Same");
  await click(buttonNamed(el, /^Show points$/));
  expect(el.textContent).toContain("Same");
  unmount();
  const edited = disc([point({ status: "done", outcome: "New", sentOutcome: "Old" })], { state: "sent", sentAt: 1 });
  const el2 = await render(panel(edited, request));
  await click(buttonNamed(el2, /^Send update$/));
  expect(request).toHaveBeenCalledWith({ type: "discussion.update", id: "d1" });
});

it("a draft Point sends its first question on Enter and shows the failure", async () => {
  const onSend = vi.fn().mockRejectedValueOnce(new Error("aside_unavailable")).mockResolvedValue(undefined);
  const el = await render(<DraftPointBody onSend={onSend} />);
  const area = el.querySelector("textarea")!;
  expect(el.textContent).toContain("Its outcome goes to the main chat when the discussion ends.");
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

const view = (...texts: string[]) => ({ order: texts.map((_, i) => `u${i}`), parts: new Map(texts.map((text, i) => [`u${i}`, { type: "user_text", text }])) });
const OUT = '<claude-ui-outcome point="p1"/>\nsummarize';

it("a done Point with no message since its outcome: Done closes the popup and sends no turn; chat after it brings Regenerate back", async () => {
  expect(outcomeStale(view("why A?", OUT))).toBe(false);
  expect(outcomeStale(view("why A?", OUT, "and B?"))).toBe(true);
  expect(outcomeStale(view("why A?", OUT, "and B?", OUT))).toBe(false);
  expect(outcomeStale(undefined)).toBeUndefined();
  const request = vi.fn(async () => ({}));
  const onClose = vi.fn();
  const done = point({ status: "done", outcome: "Use A." });
  const el = await render(<PointFooter discussion={disc([done])} point={done} request={request} stale={false} onClose={onClose} />);
  expect(buttonNamed(el, /^Regenerate$/)).toBeUndefined();
  await click(buttonNamed(el, /^Done$/));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  unmount();
  const el2 = await render(<PointFooter discussion={disc([done])} point={done} request={request} stale onClose={onClose} />);
  await click(buttonNamed(el2, /^Regenerate$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.done", id: "d1", pointId: "p1" });
  unmount();
  const failed = point({ status: "failed" });
  const el3 = await render(<PointFooter discussion={disc([failed])} point={failed} request={request} stale={false} onClose={onClose} />);
  expect(buttonNamed(el3, /^Retry$/)).toBeDefined();
});

it("the panel row hides Done/Regenerate for a done Point whose outcome is current", async () => {
  const d = disc([point({ status: "done", outcome: "Use A." })]);
  const el = await render(<DiscussionPanel discussion={d} request={vi.fn(async () => ({}))} onOpenPoint={vi.fn()} />);
  expect(buttonNamed(el, /^Regenerate$/)).toBeDefined(); // unknown
  await act(async () => setPointStale("a1", false));
  expect(buttonNamed(el, /^(Regenerate|Done)$/)).toBeUndefined();
  await act(async () => setPointStale("a1", true)); // chat in the popup re-renders the row
  expect(buttonNamed(el, /^Regenerate$/)).toBeDefined();
});

it("tags fold and the Point's first prompt shows only the question", () => {
  expect(foldedTag('<claude-ui-outcome point="p1"/>\nx')).toBe("outcome");
  expect(foldedTag('<claude-ui-brief part="m:0"/>')).toBe("brief");
  expect(foldedTag('<claude-ui-discussion id="d" points="2"/>\nx')).toBe("discussion");
  expect(foldedTag("hello")).toBeUndefined();
  expect(questionOf('<claude-ui-point id="p1"/>\nSide discussion about this part of your reply:\n"""\nq\n"""\nThe user\'s question:\nwhy A?')).toBe("why A?");
  expect(questionOf("plain")).toBe("plain");
  expect(carriedOf('<claude-ui-discussion id="d" points="1"/>\nx\nUser message:\nNow implement it')).toBe("Now implement it");
  expect(carriedOf('<claude-ui-discussion id="d" points="1"/>\nx')).toBeUndefined();
});

const banner = (d: Discussion, o: Partial<Parameters<typeof DiscussionBanner>[0]> = {}) => <DiscussionBanner discussion={d} queued={false} request={vi.fn(async () => ({}))} onGo={vi.fn()} onCancelSend={vi.fn()} {...o} />;

it("banner of an active Discussion: counters, End sends discussion.end, Cancel asks first and removes nothing until confirmed", async () => {
  const request = vi.fn(async () => ({}));
  const el = await render(banner(disc([point({ status: "done", outcome: "x" }), point({ id: "p2" })]), { request }));
  expect(el.querySelector('[role="region"]')!.getAttribute("aria-label")).toBe("Discussion");
  expect(el.textContent).toContain("Discussion: 2 points");
  expect(el.textContent).toContain("Sending a message ends the discussion and adds the outcomes");
  await click(buttonNamed(el, /^End discussion$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.end", id: "d1" });
  await click(buttonNamed(el, /^Cancel discussion$/));
  expect(el.textContent).toContain("Cancel the discussion? Its points and outcomes are removed; nothing is sent.");
  expect(request).toHaveBeenCalledTimes(1);
  await click([...el.querySelectorAll("button")].filter((b) => /^Cancel discussion$/.test(b.textContent ?? "")).at(-1));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.cancel", id: "d1" });
});

it("banner while ending: writing outcomes, then queued; Cancel send", async () => {
  const onCancelSend = vi.fn();
  const el = await render(banner(disc([point({ status: "summarizing" })], { state: "ending" }), { onCancelSend }));
  expect(el.textContent).toContain("Writing outcomes (1)… sends when ready");
  await click(buttonNamed(el, /^Cancel send$/));
  expect(onCancelSend).toHaveBeenCalled();
  unmount();
  const el2 = await render(banner(disc([point({ status: "done", outcome: "x" })], { state: "ending" }), { queued: true }));
  expect(el2.textContent).toContain("Discussion queued: sends after the current turn");
});

it("the announce turn is one collapsed row that expands to excerpt and outcome pairs; the update row says so", async () => {
  const text = '<claude-ui-discussion id="d1" points="2"/>\nThe user discussed...\n1. On: "the quote"\n   Outcome: Use A. / Keep B.\n2. On your whole reply\n   Outcome: No decision.';
  const el = await render(<DiscussionRow text={text} />);
  expect(el.textContent).toContain("Discussion: 2 points");
  expect(el.querySelector("dl")).toBeNull();
  await click(el.querySelector("button"));
  const terms = [...el.querySelectorAll("dt")].map((d) => d.textContent);
  expect(terms).toEqual(["“the quote”", "Whole reply"]);
  expect([...el.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["Use A. / Keep B.", "No decision."]);
  unmount();
  const el2 = await render(<DiscussionRow text={'<claude-ui-discussion id="d1" points="1" update="1"/>\nx'} />);
  expect(el2.textContent).toContain("Discussion update");
});

it("a Discussion that ended with nothing to send says so: no 'Sent' time, no Send update, no 'edited since sent'", { tags: ["regression"] }, async () => {
  const d = disc([point({ status: "done", outcome: "late" })], { state: "sent" });
  const el = await render(panel(d));
  expect(el.textContent).toContain("Ended, nothing to send");
  expect(el.textContent).not.toContain("Sent ");
  // A written outcome is offered as a send (never as "edited since sent").
  expect(buttonNamed(el, /^Send update$/)).toBeDefined();
  expect(el.textContent).not.toContain("Edited since sent");
  expect(editedSinceSent(d, d.points[0]!)).toBe(false);
});

it("Cancel discussion's confirm sits on its own line (the title keeps its width)", { tags: ["regression"] }, async () => {
  const el = await render(banner(disc([point()])));
  await click(buttonNamed(el, /^Cancel discussion$/));
  expect(el.querySelector('[role="group"]')!.className).toContain("basis-full");
});

it("after a restart the interrupted message is offered back; the two Cancel send controls have different names", { tags: ["regression"] }, async () => {
  const onRestoreCarry = vi.fn();
  const el = await render(banner(disc([point({ status: "done", outcome: "x" })], { carry: "my long message", notice: "Sending was interrupted by a restart. Press End again; your message was not sent." }), { onRestoreCarry }));
  await click(buttonNamed(el, /Put my message back/));
  expect(onRestoreCarry).toHaveBeenCalled();
  unmount();
  const chips = await render(<QueueChips items={[{ id: "i1", text: "", imageCount: 0, discussion: { id: "d1", points: 1, waiting: false, pending: 0 } }]} onSendNow={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onEmpty={vi.fn()} />);
  const ending = await render(banner(disc([point({ status: "done", outcome: "x" })], { state: "ending" }), { queued: true }));
  const names = [...chips.querySelectorAll("button"), ...ending.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent).filter((n) => /Cancel (the queued discussion )?send/i.test(n ?? ""));
  expect(names).toHaveLength(2);
  expect(new Set(names).size).toBe(2);
});

it("starting a Discussion on another reply asks to end the active one first; the pure rules: the active one wins, a reply can have a sent and a new Discussion", async () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const el = await render(<SwitchDiscussionDialog onConfirm={onConfirm} onCancel={onCancel} />);
  expect(el.querySelector('[role="alertdialog"]')!.textContent).toContain("End the discussion on the other reply first?");
  await click(buttonNamed(el, /^End and start$/));
  expect(onConfirm).toHaveBeenCalled();
  await click(buttonNamed(el, /^Cancel$/));
  expect(onCancel).toHaveBeenCalled();
  const sent = disc([point()], { id: "dS", state: "sent", sentAt: 1 });
  const active = disc([point({ id: "p9" })], { id: "dA" });
  const waiting = disc([point({ id: "p8" })], { id: "dE", state: "ending", partId: "m2:0" });
  expect(openDiscussion({ s: [waiting, active] }, "s")?.id).toBe("dA");
  expect(openDiscussion({ s: [waiting] }, "s")?.id).toBe("dE");
  expect(discussionsOfPart({ s: [active, sent] }, "s", "m1:0").map((d) => d.id)).toEqual(["dS", "dA"]);
});

it("a Discussion that ended with the typed message kept still has its banner with Put my message back; the banner list also holds active and ending ones", { tags: ["regression"] }, async () => {
  const kept = disc([point({ status: "done", outcome: "x" })], { id: "dK", state: "sent", carry: "my message", notice: "Not sent: a discussion on another reply is active" });
  const plain = disc([point()], { id: "dP", state: "sent", sentAt: 1 });
  expect(bannerDiscussions({ s: [kept, plain, disc([point()], { id: "dA" }), disc([point()], { id: "dE", state: "ending" })] }, "s").map((d) => d.id)).toEqual(["dK", "dA", "dE"]);
  const onRestoreCarry = vi.fn();
  const el = await render(banner(kept, { onRestoreCarry }));
  expect(buttonNamed(el, /^End discussion$/)).toBeUndefined();
  await click(buttonNamed(el, /Put my message back/));
  expect(onRestoreCarry).toHaveBeenCalled();
});

it("the queue chip counts the outcomes still to come, not all Points; the banner stats keep their own line instead of wrapping", { tags: ["regression"] }, async () => {
  const chips = await render(<QueueChips items={[{ id: "i1", text: "", imageCount: 0, discussion: { id: "d1", points: 3, waiting: true, pending: 1 } }]} onSendNow={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onEmpty={vi.fn()} />);
  expect(chips.textContent).toContain("Waiting for outcomes (1)");
  expect(chips.textContent).not.toContain("(3)");
  unmount();
  const el = await render(banner(disc([point({ status: "done", outcome: "x" }), point({ id: "p2" })])));
  expect(el.querySelector("[data-discussion-banner] span.whitespace-nowrap")!.textContent).toContain("1 done");
});

it("a Discussion that ended without a send offers Send update once a retried Point has an outcome; a draft keeps the text typed before", { tags: ["regression"] }, async () => {
  const request = vi.fn(async () => ({}));
  const empty = disc([point({ status: "skipped" })], { state: "sent" });
  expect(canSendOutcomes(empty)).toBe(false);
  const written = disc([point({ status: "done", outcome: "Use A." })], { state: "sent" });
  expect(canSendOutcomes(written)).toBe(true);
  const el = await render(panel(written, request));
  await click(buttonNamed(el, /^Send update$/));
  expect(request).toHaveBeenCalledWith({ type: "discussion.update", id: "d1" });
  unmount();
  const onText = vi.fn();
  const draft = await render(<DraftPointBody initial="typed before" onText={onText} onSend={vi.fn()} />);
  expect(draft.querySelector("textarea")!.value).toBe("typed before");
});

it("a Discussion not sent because another is active says so instead of 'nothing to send', next to its Send update", { tags: ["regression"] }, async () => {
  const d = disc([point({ status: "done", outcome: "Use A." })], { state: "sent", notice: "Not sent: a discussion on another reply is active" });
  const el = await render(panel(d));
  expect(el.querySelector("section")!.textContent).toContain("Not sent: a discussion on another reply is active");
  expect(el.textContent).not.toContain("nothing to send");
  expect(buttonNamed(el, /^Send update$/)).toBeDefined();
  unmount();
  const b = await render(banner(d));
  expect(b.textContent).not.toContain("nothing to send");
  expect(b.textContent).toContain("Not sent: a discussion on another reply is active");
});
