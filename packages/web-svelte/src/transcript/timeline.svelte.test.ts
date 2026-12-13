// @module-tag user-visible
// The rows of the session timeline: user bubble with attachments and pasted blocks, assistant text, notices, turn footer, bash card, compaction divider.
import { flushSync, mount, unmount } from "svelte";
import type { Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Timeline from "./timeline.svelte";

const view = (parts: Part[]): SessionView => parts.reduce((s, part) => applyEvent(s, { type: "event", sessionId: "s1", seq: s.lastSeq + 1, part }), emptySession());
let app: Record<string, unknown> | undefined;
let el: HTMLElement;
const show = (parts: Part[]) => {
  app = mount(Timeline, { target: el, props: { view: view(parts) } });
  flushSync();
};
const q = (sel: string) => el.querySelector<HTMLElement>(sel);

beforeEach(() => {
  el = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  el.remove();
});

describe("Timeline", () => {
  it("renders the user text as markdown with a line break kept, and the assistant text", () => {
    show([
      { type: "user_text", id: "u1", text: "first\nsecond", images: [] },
      { type: "assistant_text", id: "a1", text: "answer **bold**", streaming: false },
    ]);
    expect(q(".is-user")!.querySelector("br")).toBeTruthy();
    expect(q(".is-user")!.textContent).toContain("first");
    expect(q(".is-user")!.textContent).toContain("second");
    expect(q('[data-testid="assistant-text"] [data-streamdown="strong"]')!.textContent).toBe("bold");
  });

  it("shows a pasted block collapsed in the bubble, open on click", () => {
    show([{ type: "user_text", id: "u2", text: 'see \n\n<pasted_content id="abcd">\nline1\nline2\n</pasted_content id="abcd">\n', images: [] }]);
    const block = q('[data-testid="pasted-block"]')!;
    expect(block).toBeTruthy();
    expect(q('[data-testid="pasted-block-body"]')).toBeNull();
    block.click();
    flushSync();
    expect(q('[data-testid="pasted-block-body"]')).toBeTruthy();
  });

  it("shows notices, the interrupted line and the turn footer", () => {
    show([
      { type: "notice", id: "n1", text: "careful\n\n\n\nnow", level: "warning" },
      { type: "turn_interrupted", id: "i1" },
      { type: "turn_result", id: "t1", isError: true, durationMs: 1500, usage: { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 0, cacheCreationTokens: 0 }, costUsd: 0.5 } as Part,
    ]);
    expect(q('[data-testid="notice"]')!.textContent).toBe("careful\n\nnow");
    expect(q('[data-testid="notice"] svg[role="img"]')).toBeTruthy();
    expect(q('[data-testid="turn-interrupted"]')).toBeTruthy();
    const footer = q('[data-testid="turn-result"]')!.textContent!;
    expect(footer).toContain("1.5");
    expect(footer).toContain("1.2k");
    expect(footer).toContain("$0.5000");
  });

  it("shows a bash command with its status line", () => {
    show([{ type: "bash", id: "b1", command: "ls", stdout: "a\nb", stderr: "", status: "error", exitCode: 2 } as Part]);
    const card = q('[data-testid="bash-card"]')!;
    expect(card.getAttribute("data-status")).toBe("error");
    expect(card.querySelector("p.text-muted-foreground")!.textContent).toContain("2");
  });

  it("shows a compaction divider whose summary opens on click", () => {
    show([{ type: "compaction", id: "c1", summary: "the digest" } as Part]);
    const details = q('[data-testid="compaction-summary"]') as HTMLDetailsElement;
    expect(q('[data-testid="compaction"]')).toBeTruthy();
    expect(details.open).toBe(false);
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    flushSync();
    expect(details.textContent).toContain("the digest");
  });
});
