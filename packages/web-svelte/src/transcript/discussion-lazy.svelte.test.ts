// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import { type Component, flushSync, mount, unmount } from "svelte";
import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
import { editedSinceSent, setPointStale } from "@web/discussions.ts";
import DiscussButton from "./discuss-button.svelte";
import Banner from "./discussion-lazy-discussion-banner.svelte";
import Host from "./discussion-lazy-host.svelte";
import DiscussionRow from "./discussion-lazy-discussion-row.svelte";
import SwitchDialog from "./discussion-lazy-switch-discussion-dialog.svelte";

let cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.forEach((c) => c());
  cleanups = [];
  document.body.innerHTML = "";
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function render(C: Component<any>, props: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement("div"));
  const app = mount(C, { target, props } as never);
  flushSync();
  cleanups.push(() => void unmount(app));
  return target;
}
const settle = async () => {
  await new Promise((r) => setTimeout(r));
  flushSync();
};
const click = async (el: Element | null | undefined) => {
  (el as HTMLElement).click();
  await settle();
};
const buttonNamed = (el: Element, re: RegExp) => [...el.querySelectorAll("button")].find((b) => re.test(b.textContent?.trim() ?? "") || re.test(b.getAttribute("aria-label") ?? ""));
const typeInto = async (t: HTMLTextAreaElement, value: string) => {
  t.value = value;
  t.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
const point = (extra: Partial<DiscussionPoint> = {}): DiscussionPoint => ({ id: "p1", at: 1, sessionId: "a1", title: "Why A?", status: "open", ...extra });
const disc = (points: DiscussionPoint[], extra: Partial<Discussion> = {}): Discussion => ({ id: "d1", partId: "m1:0", at: 1, title: "Reply", state: "active", points, ...extra });
const panel = (d: Discussion, request = vi.fn(async () => ({})), onOpenPoint = vi.fn()) => render(Host, { kind: "panel", discussion: d, request, onOpenPoint });
const banner = (d: Discussion, o: Record<string, unknown> = {}) => render(Banner, { discussion: d, queued: false, request: vi.fn(async () => ({})), onGo: vi.fn(), onCancelSend: vi.fn(), ...o });

it("the Discuss button starts a Discussion; with Points it only goes to the panel", async () => {
  const onStart = vi.fn();
  const onGo = vi.fn();
  const el = render(DiscussButton, { partId: "m1:0", points: 0, onStart, onGo });
  await click(el.querySelector("button"));
  expect(onStart).toHaveBeenCalledTimes(1);
  const el2 = render(DiscussButton, { partId: "m1:0", points: 2, onStart, onGo });
  expect(el2.querySelector("button")!.textContent).toContain("Go to the discussion panel");
  await click(el2.querySelector("button"));
  expect(onGo).toHaveBeenCalledTimes(1);
  expect(onStart).toHaveBeenCalledTimes(1);
});

it("the panel is a named group with one row per Point: status text, outcome, writing state and failure reason", () => {
  const d = disc([point({ status: "done", outcome: "Use A." }), point({ id: "p2", status: "summarizing" }), point({ id: "p3", status: "failed", error: "The session closed" }), point({ id: "p4", status: "skipped", anchor: { quote: "the quote", prefix: "", suffix: "" } })]);
  const el = panel(d);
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
  const el = panel(disc([point()]), request, onOpenPoint);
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
  const el = panel(disc([point({ status: "done", outcome: "Use A." })]), request);
  expect(buttonNamed(el, /^Regenerate$/)).toBeDefined();
  await click(buttonNamed(el, /Edit outcome/));
  const area = el.querySelector("textarea")!;
  expect(area.getAttribute("aria-label")).toBe("Outcome of point 1");
  await typeInto(area, "Use B.");
  await click(buttonNamed(el, /^Save$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.outcome", id: "d1", pointId: "p1", outcome: "Use B." });
});

it("after a send an edited outcome shows the badge", () => {
  const d = disc([point({ status: "done", outcome: "New", sentOutcome: "Old" })], { state: "sent", sentAt: 1_700_000_000_000 });
  const el = panel(d);
  expect(el.textContent).toContain("Edited since sent");
  expect(el.textContent).toContain("Sent ");
});

it("Send update shows only after an edit since sent and sends discussion.update", async () => {
  const request = vi.fn(async () => ({}));
  const fresh = disc([point({ status: "done", outcome: "Same", sentOutcome: "Same" })], { state: "sent", sentAt: 1 });
  const el = panel(fresh, request);
  expect(buttonNamed(el, /^Send update$/)).toBeUndefined();
  // Nothing left to send: the panel folds to its header (the announce row lists the outcomes); Show points unfolds it.
  expect(el.textContent).not.toContain("Same");
  await click(buttonNamed(el, /^Show points$/));
  expect(el.textContent).toContain("Same");
  const edited = disc([point({ status: "done", outcome: "New", sentOutcome: "Old" })], { state: "sent", sentAt: 1 });
  const el2 = panel(edited, request);
  await click(buttonNamed(el2, /^Send update$/));
  expect(request).toHaveBeenCalledWith({ type: "discussion.update", id: "d1" });
});

it("a draft Point sends its first question on Enter and shows the failure", async () => {
  const onSend = vi.fn().mockRejectedValueOnce(new Error("aside_unavailable")).mockResolvedValue(undefined);
  const el = render(Host, { kind: "draft", onSend });
  const area = el.querySelector("textarea")!;
  expect(el.textContent).toContain("Its outcome goes to the main chat when the discussion ends.");
  expect(buttonNamed(el, /^Ask$/)!.hasAttribute("disabled")).toBe(true);
  await typeInto(area, "why A?");
  await click(buttonNamed(el, /^Ask$/));
  expect(onSend).toHaveBeenCalledWith("why A?");
  expect(el.querySelector('[role="alert"]')!.textContent?.trim()).toBe("aside_unavailable");
});

it("the Point popup footer: Done writes the outcome, the outcome card shows with Regenerate", async () => {
  const request = vi.fn(async () => ({}));
  const el = render(Host, { kind: "footer", discussion: disc([point()]), point: point(), request });
  await click(buttonNamed(el, /^Done$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.done", id: "d1", pointId: "p1" });
  const done = point({ status: "done", outcome: "Use A." });
  const el2 = render(Host, { kind: "footer", discussion: disc([done]), point: done, request });
  expect(el2.textContent).toContain("Use A.");
  expect(buttonNamed(el2, /^Regenerate$/)).toBeDefined();
});

it("a done Point with no message since its outcome: Done closes the popup and sends no turn; chat after it brings Regenerate back", async () => {
  const request = vi.fn(async () => ({}));
  const onClose = vi.fn();
  const done = point({ status: "done", outcome: "Use A." });
  const el = render(Host, { kind: "footer", discussion: disc([done]), point: done, request, stale: false, onClose });
  expect(buttonNamed(el, /^Regenerate$/)).toBeUndefined();
  await click(buttonNamed(el, /^Done$/));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  const el2 = render(Host, { kind: "footer", discussion: disc([done]), point: done, request, stale: true, onClose });
  await click(buttonNamed(el2, /^Regenerate$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.done", id: "d1", pointId: "p1" });
  const failed = point({ status: "failed" });
  const el3 = render(Host, { kind: "footer", discussion: disc([failed]), point: failed, request, stale: false, onClose });
  expect(buttonNamed(el3, /^Retry$/)).toBeDefined();
});

it("the panel row hides Done/Regenerate for a done Point whose outcome is current", async () => {
  setPointStale("a1", undefined as never);
  const d = disc([point({ status: "done", outcome: "Use A." })]);
  const el = panel(d);
  expect(buttonNamed(el, /^Regenerate$/)).toBeDefined(); // unknown
  setPointStale("a1", false);
  await settle();
  expect(buttonNamed(el, /^(Regenerate|Done)$/)).toBeUndefined();
  setPointStale("a1", true); // chat in the popup re-renders the row
  await settle();
  expect(buttonNamed(el, /^Regenerate$/)).toBeDefined();
});

it("banner of an active Discussion: counters, End sends discussion.end, Cancel asks first and removes nothing until confirmed", async () => {
  const request = vi.fn(async () => ({}));
  const el = banner(disc([point({ status: "done", outcome: "x" }), point({ id: "p2" })]), { request });
  expect(el.querySelector('[role="region"]')!.getAttribute("aria-label")).toBe("Discussion");
  expect(el.textContent).toContain("Discussion: 2 points");
  expect(el.textContent).toContain("Sending a message ends the discussion and adds the outcomes");
  await click(buttonNamed(el, /^End discussion$/));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.end", id: "d1" });
  await click(buttonNamed(el, /^Cancel discussion$/));
  expect(el.textContent).toContain("Cancel the discussion? Its points and outcomes are removed; nothing is sent.");
  expect(request).toHaveBeenCalledTimes(1);
  await click([...el.querySelectorAll("button")].filter((b) => /^Cancel discussion$/.test(b.textContent?.trim() ?? "")).at(-1));
  expect(request).toHaveBeenLastCalledWith({ type: "discussion.cancel", id: "d1" });
});

it("banner while ending: writing outcomes, then queued; Cancel send", async () => {
  const onCancelSend = vi.fn();
  const el = banner(disc([point({ status: "summarizing" })], { state: "ending" }), { onCancelSend });
  expect(el.textContent).toContain("Writing outcomes (1)… sends when ready");
  await click(buttonNamed(el, /^Cancel send$/));
  expect(onCancelSend).toHaveBeenCalled();
  const el2 = banner(disc([point({ status: "done", outcome: "x" })], { state: "ending" }), { queued: true });
  expect(el2.textContent).toContain("Discussion queued: sends after the current turn");
});

it("the announce turn is one collapsed row that expands to excerpt and outcome pairs; the update row says so", async () => {
  const text = '<claude-ui-discussion id="d1" points="2"/>\nThe user discussed...\n1. On: "the quote"\n   Outcome: Use A. / Keep B.\n2. On your whole reply\n   Outcome: No decision.';
  const el = render(DiscussionRow, { text });
  expect(el.textContent).toContain("Discussion: 2 points");
  expect(el.querySelector("dl")).toBeNull();
  await click(el.querySelector("button"));
  expect([...el.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["“the quote”", "Whole reply"]);
  expect([...el.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["Use A. / Keep B.", "No decision."]);
  const el2 = render(DiscussionRow, { text: '<claude-ui-discussion id="d1" points="1" update="1"/>\nx' });
  expect(el2.textContent).toContain("Discussion update");
});

it("a Discussion that ended with nothing to send says so: no 'Sent' time, no 'edited since sent'; a written outcome is offered as a send", () => {
  const d = disc([point({ status: "done", outcome: "late" })], { state: "sent" });
  const el = panel(d);
  expect(el.textContent).toContain("Ended, nothing to send");
  expect(el.textContent).not.toContain("Sent ");
  expect(buttonNamed(el, /^Send update$/)).toBeDefined();
  expect(el.textContent).not.toContain("Edited since sent");
  expect(editedSinceSent(d, d.points[0]!)).toBe(false);
});

it("Cancel discussion's confirm sits on its own line (the title keeps its width)", async () => {
  const el = banner(disc([point()]));
  await click(buttonNamed(el, /^Cancel discussion$/));
  expect(el.querySelector('[role="group"]')!.className).toContain("basis-full");
});

it("after a restart the interrupted message is offered back", async () => {
  const onRestoreCarry = vi.fn();
  const el = banner(disc([point({ status: "done", outcome: "x" })], { carry: "my long message", notice: "Sending was interrupted by a restart. Press End again; your message was not sent." }), { onRestoreCarry });
  await click(buttonNamed(el, /Put my message back/));
  expect(onRestoreCarry).toHaveBeenCalled();
});

it("starting a Discussion on another reply asks to end the active one first", async () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const el = render(SwitchDialog, { onConfirm, onCancel });
  expect(el.querySelector('[role="alertdialog"]')!.textContent).toContain("End the discussion on the other reply first?");
  await click(buttonNamed(el, /^End and start$/));
  expect(onConfirm).toHaveBeenCalled();
  await click(buttonNamed(el, /^Cancel$/));
  expect(onCancel).toHaveBeenCalled();
});

it("a Discussion that ended without a send offers Send update once a retried Point has an outcome; a draft keeps the text typed before", async () => {
  const request = vi.fn(async () => ({}));
  const written = disc([point({ status: "done", outcome: "Use A." })], { state: "sent" });
  const el = panel(written, request);
  await click(buttonNamed(el, /^Send update$/));
  expect(request).toHaveBeenCalledWith({ type: "discussion.update", id: "d1" });
  const draft = render(Host, { kind: "draft", initial: "typed before", onText: vi.fn(), onSend: vi.fn() });
  expect(draft.querySelector("textarea")!.value).toBe("typed before");
});

it("a Discussion not sent because another is active says so instead of 'nothing to send', next to its Send update", () => {
  const d = disc([point({ status: "done", outcome: "Use A." })], { state: "sent", notice: "Not sent: a discussion on another reply is active" });
  const el = panel(d);
  expect(el.querySelector("section")!.textContent).toContain("Not sent: a discussion on another reply is active");
  expect(el.textContent).not.toContain("nothing to send");
  expect(buttonNamed(el, /^Send update$/)).toBeDefined();
  const b = banner(d);
  expect(b.textContent).not.toContain("nothing to send");
  expect(b.textContent).toContain("Not sent: a discussion on another reply is active");
});
