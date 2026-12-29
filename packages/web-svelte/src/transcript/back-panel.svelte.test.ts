// @module-tag user-visible
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Component, flushSync, mount, unmount } from "svelte";
import type { BackMark } from "@claude-ui/protocol";
import { resetBack, setBack } from "@web/back-marks.ts";
import BackButton from "./back-panel-back-button.svelte";
import BackPanel from "./back-panel.svelte";
import BriefRow from "./back-panel-brief-row.svelte";
import CardsHost from "./back-panel-cards-host.svelte";

let cleanups: Array<() => void> = [];
beforeEach(resetBack);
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
  return { el: target };
}
const settle = async () => {
  await new Promise((r) => setTimeout(r));
  flushSync();
};
const click = async (el: Element | null | undefined) => {
  (el as HTMLElement).click();
  await settle();
};
const type = async (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
const key = async (el: Element, k: string) => {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  await settle();
};
const buttonByText = (el: Element, text: string) => [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
const BRIEF = "About: A fix\nFocus now: the test\nNext: run it";
const mark = (extra: Partial<BackMark> = {}): BackMark => ({ partId: "m1:0", at: 1_700_000_000_000, title: "Reply title", lastLine: "Last", prompt: "Prompt", ...extra });
const panel = (m: BackMark, o: Record<string, unknown> = {}) => render(BackPanel, { sessionId: "s", mark: m, stale: 0, request: vi.fn(async () => ({})), ...o }).el;

it("the button is named, and once marked it is a plain button that goes to the panel (no aria-pressed)", async () => {
  const onMark = vi.fn();
  const onGo = vi.fn();
  const b = render(BackButton, { partId: "m1:0", marked: false, onMark, onGo }).el.querySelector("button")!;
  expect(b.textContent).toContain("I'll be back: mark this reply to come back to");
  await click(b);
  expect(onMark).toHaveBeenCalledTimes(1);
  const b2 = render(BackButton, { partId: "m1:0", marked: true, onMark, onGo }).el.querySelector("button")!;
  expect(b2.textContent).toContain("Marked: go to the mark");
  expect(b2.hasAttribute("aria-pressed")).toBe(false);
  expect(b2.hasAttribute("data-back-button")).toBe(true);
  await click(b2);
  expect(onGo).toHaveBeenCalledTimes(1);
  expect(onMark).toHaveBeenCalledTimes(1);
});

it("running: spinner text, skeleton, status; queued; paused states", async () => {
  let el = await panel(mark({ briefState: "running" }));
  expect(el.querySelector('[role="group"]')!.getAttribute("aria-labelledby")).toBeTruthy();
  expect(el.textContent).toContain("Writing brief…");
  expect(el.querySelector('[data-testid="back-skeleton"]')).not.toBeNull();
  expect(el.querySelector('[role="status"]')!.textContent?.trim()).toBe("Writing brief…");
  el = panel(mark({ briefState: "queued" }));
  expect(el.querySelector('[role="status"]')!.textContent?.trim()).toBe("Brief queued: starts after the current turn");
  el = panel(mark({ briefState: "queued" }), { held: { reason: "not_live" } });
  expect(el.querySelector('[role="status"]')!.textContent?.trim()).toBe("Brief paused: the session stopped with an error");
  el = panel(mark({ briefState: "queued" }), { held: { reason: "usage_limit", until: 1_700_000_000_000 } });
  expect(el.querySelector('[role="status"]')!.textContent?.trim()).toMatch(/^Brief paused until .+ \(usage limit\)$/);
});

it("ready: labelled rows; stale: count and Refresh that sends back.brief; refreshing keeps the old brief and disables Refresh", async () => {
  const request = vi.fn(async () => ({}));
  const m = mark({ brief: { text: BRIEF, at: 1_700_000_000_000 } });
  let el = panel(m, { stale: 2, request });
  expect([...el.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["About", "Focus now", "Next"]);
  expect(el.textContent).toContain("2 turns since this brief");
  await click(buttonByText(el, "Refresh brief"));
  expect(request).toHaveBeenCalledWith({ type: "back.brief", sessionId: "s", partId: "m1:0" });
  el = panel({ ...m, briefState: "running" }, { stale: 2 });
  expect(el.textContent).toContain("A fix");
  expect(el.textContent).toContain("Writing a new brief…");
  expect(buttonByText(el, "Refresh brief")!.hasAttribute("disabled")).toBe(true);
});

it("failed without a brief shows the fallback and Retry; failed with an older brief keeps it", async () => {
  const request = vi.fn(async () => ({}));
  let el = panel(mark({ briefState: "failed", briefError: "Interrupted by a restart", note: "Do X" }), { request });
  const fb = el.querySelector('[data-testid="back-fallback"]')!;
  expect([...fb.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["About", "Last reply", "Next"]);
  expect([...fb.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["Prompt", "Last", "Do X"]);
  expect(el.textContent).toContain("Brief not written: Interrupted by a restart");
  await click(buttonByText(el, "Retry"));
  expect(request).toHaveBeenCalledWith({ type: "back.brief", sessionId: "s", partId: "m1:0" });
  el = panel(mark({ briefState: "failed", briefError: "x", brief: { text: BRIEF, at: 1 } }));
  expect(el.querySelector('[data-testid="back-fallback"]')).toBeNull();
  expect(el.textContent).toContain("A fix");
  expect(el.textContent).toContain("Brief not written: x");
});

it("interval field: abc + Enter shows the alert, aria-invalid and keeps focus; typing clears; 2h sets", async () => {
  const request = vi.fn(async () => ({}));
  const el = panel(mark({ brief: { text: BRIEF, at: 1 } }), { request });
  const input = el.querySelector<HTMLInputElement>('input[placeholder="30m"]')!;
  expect(el.querySelector(`label[for="${input.id}"]`)!.textContent?.trim()).toBe("Remind me in");
  expect(el.textContent).toContain("A number and m, h or d, from 1m to 7d.");
  input.focus();
  await type(input, "abc");
  await key(input, "Enter");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(el.querySelector('[role="alert"]')!.textContent?.trim()).toBe("Use a number and m, h or d, e.g. 30m, 2h, 1d");
  expect(document.activeElement).toBe(input);
  expect(request).not.toHaveBeenCalled();
  await type(input, "0m");
  expect(el.querySelector('[role="alert"]')).toBeNull();
  await key(input, "Enter");
  expect(el.querySelector('[role="alert"]')!.textContent?.trim()).toBe("At least 1m");
  await type(input, "8d");
  await key(input, "Enter");
  expect(el.querySelector('[role="alert"]')!.textContent?.trim()).toBe("At most 7d");
  await type(input, "2h");
  await key(input, "Enter");
  expect(request).toHaveBeenCalledWith({ type: "back.set", sessionId: "s", partId: "m1:0", title: "Reply title", remindMs: 7_200_000 });
});

it("armed reminder shows the line with Change and Clear; fired shows Snooze with the stored interval and Dismiss", async () => {
  const request = vi.fn(async () => ({}));
  let el = panel(mark({ remindMs: 7_200_000, remindAt: 1_700_007_200_000 }), { request });
  expect(el.textContent).toMatch(/Reminds .+ \(in 2h\)/);
  await click(el.querySelector('button[aria-label="Clear reminder"]'));
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ remindMs: null }));
  el = panel(mark({ remindMs: 7_200_000, remindAt: 1_700_007_200_000, remindedAt: 1_700_007_300_000 }), { request });
  const snooze = el.querySelector('button[aria-label="Snooze 2 hours"]')!;
  expect(snooze.textContent?.trim()).toBe("Snooze 2h");
  expect(el.querySelector('button[aria-label="Dismiss reminder"]')).not.toBeNull();
  await click(snooze);
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ type: "back.set", remindMs: 7_200_000 }));
});

it("note: saves on Enter and blur, shows Saved, the counter from 240 characters, and caps at 280", async () => {
  const request = vi.fn(async () => ({}));
  const el = panel(mark({ brief: { text: BRIEF, at: 1 } }), { request });
  const note = el.querySelector<HTMLInputElement>('input[maxlength="280"]')!;
  expect(el.querySelector(`label[for="${note.id}"]`)!.textContent?.trim()).toBe("Note");
  await type(note, "x".repeat(245));
  expect(el.textContent).toContain("245/280");
  await key(note, "Enter");
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ type: "back.set", note: "x".repeat(245) }));
  expect(el.textContent).toContain("Saved");
});

it("Done removes via back.done, announces and hands focus back through onRemoved", async () => {
  const request = vi.fn(async () => ({}));
  const onNotice = vi.fn();
  const onRemoved = vi.fn();
  const el = panel(mark(), { request, onNotice, onRemoved });
  await click(el.querySelector('button[aria-label="Done: remove this mark"]'));
  expect(request).toHaveBeenCalledWith({ type: "back.done", sessionId: "s", partId: "m1:0" });
  expect(onNotice).toHaveBeenCalledWith("Mark removed");
  expect(onRemoved).toHaveBeenCalled();
});

it("tab order of the panel: Done, Refresh, Note, Remind me in, Set", () => {
  const el = panel(mark({ brief: { text: BRIEF, at: 1 } }), { stale: 1 });
  const names = [...el.querySelectorAll<HTMLElement>("button, input")].map((n) => n.getAttribute("aria-label") ?? n.getAttribute("placeholder") ?? n.textContent?.trim());
  expect(names).toEqual(["Done: remove this mark", "Refresh brief", "What to do when you come back (optional)", "30m", "Set"]);
});

it("collapsed brief row: a button with aria-expanded toggled by click, about line in the subtitle", async () => {
  const el = render(BriefRow, { answer: BRIEF }).el;
  const b = el.querySelector("button")!;
  expect(b.getAttribute("aria-expanded")).toBe("false");
  expect(b.textContent).toContain("Brief for your mark");
  expect(b.textContent).toContain("About: A fix");
  await click(b);
  expect(b.getAttribute("aria-expanded")).toBe("true");
  expect(el.textContent).toContain("Focus now");
});

it("reminder card: only from a live change; Open, Snooze 2h, Dismiss in that order; stays until an action", async () => {
  const request = vi.fn(async () => ({}));
  const onOpen = vi.fn();
  const base = { partId: "m1:0", at: 1, title: "Reply title", remindMs: 7_200_000, remindAt: 100 };
  setBack({ marks: { s: [{ ...base, remindedAt: 150 }] } } as never, true);
  const el = render(CardsHost, { onOpen, request }).el;
  expect(el.querySelector('[data-testid="back-reminder-card"]')).toBeNull();
  setBack({ marks: { s: [{ ...base, remindedAt: 200 }] } } as never);
  await settle();
  const card = el.querySelector('[data-testid="back-reminder-card"]')!;
  expect(card.textContent).toContain("Come back: My session");
  const names = [...card.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
  expect(names).toEqual(["Dismiss", "Open", "Snooze 2 hours", "Dismiss reminder"]);
  expect(card.contains(document.activeElement)).toBe(false);
  // The live region exists outside the card and announces it without taking focus.
  expect(el.querySelector("div.sr-only[role=status]")!.textContent?.trim()).toBe("Reminder: come back to My session");
  await click(buttonByText(card, "Snooze 2h"));
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ type: "back.set", remindMs: 7_200_000 }));
  // The daemon's settings_changed (mark re-armed) arrives before the reply: the card still shows "Snoozed until" for its 3 s.
  setBack({ marks: { s: [{ ...base }] } } as never);
  await settle();
  expect(card.isConnected).toBe(true);
  expect(card.querySelector('[role="status"]')!.textContent).toMatch(/^\s*Snoozed until /);
  await click(card.querySelector("button"));
  expect(el.querySelector('[data-testid="back-reminder-card"]')).toBeNull();
});

it("an open reminder card returns after its Side's marks left the list; a removed reminder does not", { tags: ["regression"] }, async () => {
  const base = { partId: "m1:0", at: 1, title: "Reply title", remindMs: 7_200_000, remindAt: 100 };
  setBack({ marks: { s: [base] } } as never, true);
  const el = render(CardsHost, { onOpen: vi.fn(), request: vi.fn(async () => ({})) }).el;
  const card = () => el.querySelector('[data-testid="back-reminder-card"]');
  const receive = async (marks: object, first = false) => {
    setBack({ marks } as never, first);
    await settle();
  };
  await receive({ s: [{ ...base, remindedAt: 200 }] });
  await receive({}, true);
  expect(card()).toBeNull();
  await receive({ s: [{ ...base, remindedAt: 200 }] });
  expect(card()).not.toBeNull();
  await receive({ s: [base] });
  await receive({ s: [{ ...base, remindedAt: 200 }] }, true);
  expect(card()).toBeNull();
});
