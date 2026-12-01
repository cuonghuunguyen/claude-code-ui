// @module-tag user-visible
// @vitest-environment jsdom
// Discussion mode in a real timeline shape: the reply is followed by the turn's result row, which is where the action row sits.
import type { Discussion, Part } from "@claude-ui/protocol";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionPane } from "./App.tsx";
import { resetDiscussions, setDiscussions } from "./discussions.ts";
import { applyEvent, emptySession, type SessionView } from "./store.ts";

Element.prototype.scrollIntoView ??= () => {};
const noop = () => {};
const view = (parts: Part[]): SessionView => parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s1", seq: i + 1, part }), emptySession());
const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
beforeEach(resetDiscussions);
afterEach(() => act(() => root.render(<></>)));

const request = vi.fn(async () => ({}));
/** The Discussion UI loads lazily: let its chunks arrive. */
const loaded = async (ready: () => boolean = () => !!el.querySelector("[data-discuss-part]")) => {
  for (let i = 0; i < 100 && !ready(); i++) await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
};
const render = async (v: SessionView, ready: string = "[data-discuss-part]") => {
  await act(async () =>
    root.render(
      <SessionPane
        scrollKey={0}
        onInserted={noop}
        connected
        session={{ id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: [] }}
        view={v}
        models={[]}
        onModel={noop}
        onMode={noop}
        onEffort={noop}
        onUpload={async () => ""}
        onPrompt={async () => {}}
        onSearch={async () => []}
        onInterrupt={noop}
        onRewindPreview={async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false })}
        onRewind={async () => {}}
        onRespond={noop}
        onAnswer={noop}
        onBack={async () => ({})}
        onDiscussion={request}
        onDiscussStart={noop}
        onOpenPoint={noop}
      />,
    ),
  );
  await loaded(() => !!el.querySelector(ready));
};

const turnResult = (id = "r1"): Part => ({ type: "turn_result", id, durationMs: 1000, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0 }, isError: false });
const text = (id: string, t: string): Part => ({ type: "assistant_text", id, text: t, streaming: false });
const user = (id: string, t: string): Part => ({ type: "user_text", id, text: t, images: [] });
const disc = (extra: Partial<Discussion> = {}): Discussion => ({ id: "d1", partId: "m2:0", at: 1, title: "Reply", state: "active", points: [{ id: "p1", at: 1, sessionId: "a1", title: "q", status: "done", outcome: "Use A." }], ...extra });
const click = (e: Element | null | undefined) => act(async () => void (e as HTMLElement).click());

it("the turn-end reply is wrapped for highlights and the selection button although the turn's result row follows it; an earlier text of the turn is not", async () => {
  await render(view([user("u1", "go"), text("m1:0", "First"), text("m2:0", "The final reply"), turnResult()]));
  const wraps = [...el.querySelectorAll<HTMLElement>("[data-discuss-part]")];
  expect(wraps.map((w) => w.dataset.discussPart)).toEqual(["m2:0"]);
  expect(wraps[0]!.textContent).toContain("The final reply");
  expect(wraps[0]!.dataset.discussOwner).toBe("s1");
  expect(el.querySelector("[data-discuss-button]")).not.toBeNull();
});

it("a whole-reply Point shows a chip under the reply that opens the outcome card; Open discussion goes to the Point", async () => {
  setDiscussions({ byOwner: { s1: [disc()] } });
  await render(view([user("u1", "go"), text("m2:0", "The final reply"), turnResult()]), "[data-whole-chip]");
  const chip = el.querySelector<HTMLElement>("[data-whole-chip]")!;
  expect(chip.textContent).toContain("Whole reply");
  await click(chip);
  const card = document.querySelector('[data-testid="outcome-popover"]')!;
  expect(card.textContent).toContain("Use A.");
  expect(card.textContent).toContain("Open discussion");
});

it("the announce turn is one row with the typed message as a normal bubble, and the agent's reply and tools stay", { tags: ["regression"] }, async () => {
  await render(
    view([
      user("u1", '<claude-ui-discussion id="d1" points="1"/>\nThe user discussed...\n1. On your whole reply\n   Outcome: Use A.\nUser message:\nNow implement it'),
      text("m1:0", "OK, implementing with A."),
      turnResult(),
    ]),
    '[data-testid="discussion-row"]',
  );
  expect(el.querySelector('[data-testid="discussion-row"]')!.textContent).toContain("Discussion: 1 point");
  expect([...el.querySelectorAll('[data-testid="user-message"]')].map((n) => n.textContent)).toEqual(["Now implement it"]);
  expect(el.textContent).toContain("OK, implementing with A.");
});

it("a normal message while a Discussion is active ends it and is carried instead of being sent as a prompt", async () => {
  setDiscussions({ byOwner: { s1: [disc()] } });
  const onPrompt = vi.fn(async () => {});
  request.mockClear();
  await act(async () =>
    root.render(
      <SessionPane scrollKey={0} onInserted={noop} connected session={{ id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: [] }} view={view([user("u1", "go"), text("m2:0", "Reply"), turnResult()])} models={[]} onModel={noop} onMode={noop} onEffort={noop} onUpload={async () => ""} onPrompt={onPrompt} onSearch={async () => []} onInterrupt={noop} onRewindPreview={async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false })} onRewind={async () => {}} onRespond={noop} onAnswer={noop} onBack={async () => ({})} onDiscussion={request} onDiscussStart={noop} onOpenPoint={noop} />,
    ),
  );
  await loaded(() => !!el.querySelector("[data-discuss-part]"));
  const box = el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')!;
  const type = async (t: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, t);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  };
  await type("Now implement it");
  expect(request).toHaveBeenCalledWith({ type: "discussion.end", sessionId: "s1", id: "d1", carry: { text: "Now implement it", images: [] } });
  expect(onPrompt).not.toHaveBeenCalled();
});

it("the Discussion banner stays reachable while a permission card is pending; every active or ending Discussion has its banner", { tags: ["regression"] }, async () => {
  setDiscussions({ byOwner: { s1: [disc({ id: "dE", partId: "m1:0", state: "ending" }), disc()] } });
  await render(view([user("u1", "go"), text("m2:0", "Reply"), { type: "permission_request", id: "perm1", requestId: "r1", toolUseId: "t1", tool: "Bash", input: { command: "npm test" }, suggestions: [], settled: false } as Part]), "[data-discussion-banner]");
  expect(el.querySelectorAll("[data-discussion-banner]")).toHaveLength(2);
  expect([...el.querySelectorAll("[data-discussion-banner]")].map((b) => /^(End discussion|Cancel send)/.test(b.textContent ?? "") || b.textContent)).toBeTruthy();
  const names = [...el.querySelectorAll("[data-discussion-banner] button")].map((b) => b.textContent);
  expect(names).toContain("End discussion");
  expect(names).toContain("Cancel send");
  // The permission card is there too.
  expect(el.textContent).toContain("npm test");
});
