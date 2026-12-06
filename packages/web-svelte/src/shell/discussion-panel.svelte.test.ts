// @module-tag user-visible
// Ported from packages/web/src/discussion-panel.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import type { ComponentProps } from "svelte";
import { act, createRoot, h, settle, type Element as TestElement } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { Discussion, DiscussionPoint } from "@claude-ui/protocol";
import DiscussButton from "@/transcript/discuss-button.svelte";
import DiscussionBanner from "@/transcript/discussion-lazy-discussion-banner.svelte";
import DraftPointBody from "@/transcript/discussion-lazy-draft-point-body.svelte";
import PointFooter from "@/transcript/discussion-lazy-point-footer.svelte";
import SwitchDiscussionDialog from "@/transcript/discussion-lazy-switch-discussion-dialog.svelte";
import { DiscussionPanel, DiscussionRow } from "@/transcript/discussion-parts.ts";
import { canSendOutcomes, carriedOf, discussionsOfPart, editedSinceSent, foldedTag, openDiscussion, outcomeStale, questionOf, setPointStale, bannerDiscussions } from "@web/discussions.ts";
import QueueChips from "@/composer/queue-chips.svelte";

let unmount = () => {};
afterEach(() => unmount());
async function render(ui: TestElement) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(ui); await settle();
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
const panel = (d: Discussion, request = vi.fn(async () => ({})), onOpenPoint = vi.fn()) => h(DiscussionPanel, { discussion: d, request: request, onOpenPoint: onOpenPoint });

const view = (...texts: string[]) => ({ order: texts.map((_, i) => `u${i}`), parts: new Map(texts.map((text, i) => [`u${i}`, { type: "user_text", text }])) });
const OUT = '<claude-ui-outcome point="p1"/>\nsummarize';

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

const banner = (d: Discussion, o: Partial<ComponentProps<typeof DiscussionBanner>> = {}) => h(DiscussionBanner, { discussion: d, queued: false, request: vi.fn(async () => ({})), onGo: vi.fn(), onCancelSend: vi.fn(), ...o });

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

it("after a restart the interrupted message is offered back; the two Cancel send controls have different names", { tags: ["regression"] }, async () => {
  const onRestoreCarry = vi.fn();
  const el = await render(banner(disc([point({ status: "done", outcome: "x" })], { carry: "my long message", notice: "Sending was interrupted by a restart. Press End again; your message was not sent." }), { onRestoreCarry }));
  await click(buttonNamed(el, /Put my message back/));
  expect(onRestoreCarry).toHaveBeenCalled();
  unmount();
  const chips = await render(h(QueueChips, { items: [{ id: "i1", text: "", imageCount: 0, discussion: { id: "d1", points: 1, waiting: false, pending: 0 } }], onSendNow: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onEmpty: vi.fn() }));
  const ending = await render(banner(disc([point({ status: "done", outcome: "x" })], { state: "ending" }), { queued: true }));
  const names = [...chips.querySelectorAll("button"), ...ending.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent).filter((n) => /Cancel (the queued discussion )?send/i.test(n ?? ""));
  expect(names).toHaveLength(2);
  expect(new Set(names).size).toBe(2);
});

it("starting a Discussion on another reply asks to end the active one first; the pure rules: the active one wins, a reply can have a sent and a new Discussion", async () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const el = await render(h(SwitchDiscussionDialog, { onConfirm: onConfirm, onCancel: onCancel }));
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
  const chips = await render(h(QueueChips, { items: [{ id: "i1", text: "", imageCount: 0, discussion: { id: "d1", points: 3, waiting: true, pending: 1 } }], onSendNow: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onEmpty: vi.fn() }));
  expect(chips.textContent).toContain("Waiting for outcomes (1)");
  expect(chips.textContent).not.toContain("(3)");
  unmount();
  const el = await render(banner(disc([point({ status: "done", outcome: "x" }), point({ id: "p2" })])));
  expect(el.querySelector("[data-discussion-banner] span.whitespace-nowrap")!.textContent).toContain("1 done");
});

