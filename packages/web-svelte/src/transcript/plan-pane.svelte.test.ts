// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import PlanPane from "./plan-pane.svelte";

const planCall = (id: string, plan: string): Part => ({ type: "tool_call", id, toolUseId: id, tool: "ExitPlanMode", input: { plan }, status: "done" });
const perm = (settled = false): Part => ({ type: "permission_request", id: "perm", requestId: "r", toolUseId: "p1", tool: "ExitPlanMode", input: { plan: "x" }, suggestions: [], settled }) as Part;
const view = (parts: Part[]) => parts.reduce((s, part, i) => applyEvent(s, { type: "event", sessionId: "s1", seq: i + 1, part }), emptySession());

let app: Record<string, unknown> | undefined;
const mountPane = (props: { view: SessionView | undefined; failed?: boolean; onGoToRequest?: () => void }) => {
  const state = $state({ label: "Plan", onGoToRequest: () => {}, ...props });
  app = mount(PlanPane, { target: document.body, props: state });
  flushSync();
  return state;
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

describe("PlanPane", () => {
  it("shows the newest plan markdown and updates when a newer plan arrives", () => {
    const p = mountPane({ view: view([planCall("a", "# Old plan")]) });
    expect(q("plan-pane")!.getAttribute("aria-label")).toBe("Plan");
    expect(document.body.textContent).toContain("Old plan");
    p.view = view([planCall("a", "# Old plan"), planCall("b", "# Newer plan")]);
    flushSync();
    expect(document.body.textContent).toContain("Newer plan");
    expect(document.body.textContent).not.toContain("Old plan");
  });

  it('shows "Waiting for your answer" and Go to request while the plan approval is pending; no approve buttons', () => {
    const go = vi.fn();
    const p = mountPane({ view: view([planCall("a", "# P"), perm()]), onGoToRequest: go });
    expect(q("plan-waiting")!.textContent).toContain("Waiting for your answer");
    q("plan-go-to-request")!.click();
    expect(go).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toMatch(/Yes|Allow|Deny|Approve/);
    p.view = view([planCall("a", "# P"), perm(true)]);
    flushSync();
    expect(q("plan-waiting")).toBeNull();
  });

  it('shows "No plan in this session yet." without a plan and "Loading plan…" without a view', () => {
    const p = mountPane({ view: view([]) });
    expect(q("plan-empty")!.textContent).toBe("No plan in this session yet.");
    p.view = undefined;
    flushSync();
    expect(document.body.textContent).toBe("Loading plan…");
    p.failed = true;
    flushSync();
    expect(q("plan-failed")!.textContent).toBe("Could not load this session.");
  });
});
