// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import type { SessionListItem, Worktree, WorktreeStatusResult } from "@claude-ui/protocol";
import type { CleanupScope } from "@web/cleanup.ts";
import CleanupDialog from "./cleanup-dialog.svelte";
import { click, q, render, settle } from "./dialogs-test-utils.svelte";

const NOW = Date.now();
const item = (id: string, cwd: string, o: Partial<SessionListItem> = {}): SessionListItem => ({ id, cwd, title: id, lastActivity: NOW, archived: false, transcript: true, state: "idle", ...o }) as SessionListItem;
const st = (o: Partial<WorktreeStatusResult> = {}): WorktreeStatusResult => ({ checkedAt: 0, uncommitted: 0, untracked: 0, commits: 0, ahead: 0, ignored: 0, branch: "b", branchMerged: false, running: 0, safety: "safe", ...o });
const M = "/r";
const P = (n: string) => `/r/.claude/worktrees/${n}`;
const worktrees: Record<string, Worktree[]> = {
  [M]: [
    { path: M, branch: "main", main: true },
    { path: P("safe"), branch: "worktree-safe", main: false },
    { path: P("work"), branch: "worktree-work", main: false },
    { path: P("busy"), branch: "worktree-busy", main: false },
    { path: "/x/ext", branch: "feat", main: false },
  ],
};
const STATUS: Record<string, WorktreeStatusResult> = {
  [P("safe")]: st(),
  [P("work")]: st({ safety: "has_work", uncommitted: 2, ahead: 1 }),
  [P("busy")]: st({ safety: "blocked", blocked: "sessions_running", running: 1 }),
  "/x/ext": st({ branchMerged: true, ignored: 3 }),
};
const list = [
  item("co", M, { coordinator: true, state: "closed", live: false }),
  item("w-closed", M, { coordinatorId: "co", workerName: "closed-one", state: "closed", live: false }),
  item("w-idle", M, { coordinatorId: "co", workerName: "idle-one", state: "idle" }),
  item("w-wt", P("safe"), { coordinatorId: "co", workerName: "in-wt", state: "closed", live: false }),
];

let view: ReturnType<typeof render> | undefined;
afterEach(() => view?.unmount());

async function open(o: { scope?: CleanupScope; remove?: (m: { type: string; path?: string }) => Promise<object>; list?: SessionListItem[] } = {}) {
  const sent: Record<string, unknown>[] = [];
  const request = vi.fn(async (m: Record<string, unknown>) => {
    sent.push(m);
    if (m.type === "worktree.cached") return { statuses: {} };
    if (m.type === "worktree.status") return STATUS[m.path as string]!;
    return (o.remove ?? (async () => ({})))(m as never);
  });
  const onClose = vi.fn();
  const onDone = vi.fn();
  const onRemoving = vi.fn();
  view?.unmount();
  view = render(CleanupDialog, { scope: o.scope ?? { kind: "all" }, list: o.list ?? list, worktrees, state: (s: SessionListItem) => s.state, request, onClose, onDone, onRemoving });
  await settle();
  return { sent, onClose, onDone, onRemoving };
}
const qa = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const row = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
const check = (key: string) => row(key).querySelector<HTMLInputElement>('[data-testid="cleanup-check"]')!;
const confirm = () => q<HTMLButtonElement>("cleanup-confirm")!;

it("lists worktrees with External tag and safety badges once statuses arrive; a Blocked checkbox is disabled and described by its reason", async () => {
  await open();
  const text = (key: string) => row(key).textContent;
  expect(text(`wt:${P("safe")}`)).toContain("Safe");
  expect(text(`wt:${P("work")}`)).toContain("Has work: 2 files, 1 commit");
  expect(text(`wt:${P("busy")}`)).toContain("Blocked: A session there is running or needs input");
  expect(text("wt:/x/ext")).toContain("External");
  expect(text(`wt:${P("safe")}`)).not.toContain("External");
  const c = check(`wt:${P("busy")}`);
  expect(c.disabled).toBe(true);
  expect(document.getElementById(c.getAttribute("aria-describedby")!)!.textContent).toContain("Blocked: A session there is running or needs input");
  expect(text("wt:/x/ext")).toContain("3 ignored files will be deleted");
});

it("pre-selects Safe managed worktrees and closed workers; button reads 'Remove 2'", async () => {
  await open({ list: list.filter((s) => s.id !== "w-wt") });
  const on = qa('[data-testid="cleanup-row"]').filter((r) => r.querySelector<HTMLInputElement>('[data-testid="cleanup-check"]')!.checked).map((r) => r.dataset.key);
  expect(on).toEqual([`wt:${P("safe")}`, "wk:w-closed"]);
  expect(confirm().textContent?.trim()).toBe("Remove 2");
  expect(q("cleanup-ack")).toBeNull();
});

it("ticking a Has work row reads 'Remove 3 (1 with unsaved work)' and stays disabled until the acknowledge box is ticked", async () => {
  await open({ list: list.filter((s) => s.id !== "w-wt") });
  await click(check(`wt:${P("work")}`));
  expect(confirm().textContent?.trim()).toBe("Remove 3 (1 with unsaved work)");
  expect(confirm().disabled).toBe(true);
  expect(q("cleanup-ack")!.closest("label")!.textContent?.trim()).toBe("Discard uncommitted files and unpushed commits in 1 worktree");
  await click(q("cleanup-ack"));
  expect(confirm().disabled).toBe(false);
  await click(check(`wt:${P("work")}`));
  expect(confirm().textContent?.trim()).toBe("Remove 2");
  expect(confirm().disabled).toBe(false);
});

it("Also delete branch shows only for a merged kept branch and sends deleteBranch", async () => {
  const { sent } = await open({ list: [] });
  expect(q("cleanup-delete-branch")).toBeNull();
  await click(check("wt:/x/ext"));
  const box = q<HTMLInputElement>("cleanup-delete-branch")!;
  expect(box.closest("label")!.textContent?.trim()).toBe("Also delete branch feat");
  await click(box);
  await click(confirm());
  await settle();
  expect(sent.filter((m) => m.type === "worktree.remove")).toEqual([
    { type: "worktree.remove", cwd: M, path: P("safe"), expectSafe: true, expect: { uncommitted: 0, ahead: 0, ignored: 0 }, deleteBranch: false },
    { type: "worktree.remove", cwd: M, path: "/x/ext", expectSafe: true, expect: { uncommitted: 0, ahead: 0, ignored: 3 }, deleteBranch: true },
  ]);
});

it("Also remove its worktree on a worker ticks the worktree row", async () => {
  await open({ scope: { kind: "coordinator", id: "co", title: "Boss" } });
  const also = () => row("wk:w-wt").querySelector<HTMLInputElement>('[data-testid="cleanup-also-worktree"]')!;
  expect(also().checked).toBe(true);
  await click(also());
  expect(check(`wt:${P("safe")}`).checked).toBe(false);
  await click(also());
  expect(check(`wt:${P("safe")}`).checked).toBe(true);
});

it("Only safe hides the rows with work or blocked", async () => {
  await open();
  await click(q("cleanup-only-safe"));
  const keys = qa('[data-testid="cleanup-row"]').map((r) => r.dataset.key);
  expect(keys).not.toContain(`wt:${P("work")}`);
  expect(keys).not.toContain(`wt:${P("busy")}`);
});

it("run sends one request at a time, then shows 'Removed 2, skipped 1' with the skipped reason; Close gets focus; onDone called", async () => {
  let active = 0;
  let max = 0;
  const { onDone, onClose, sent } = await open({
    list: list.filter((s) => s.id === "w-closed" || s.id === "co"),
    remove: async (m) => {
      active++;
      max = Math.max(max, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (m.type === "worktree.remove" && m.path === P("safe")) throw new Error("Changed since it was checked: 1 files, 0 commits");
      return {};
    },
  });
  // `remove` answers git.fetch too, after 5 ms; the statuses come after it, and a row's box is disabled while its status is checking.
  await vi.waitFor(() => expect(check("wt:/x/ext").disabled).toBe(false), { timeout: 3000 });
  await click(check("wt:/x/ext"));
  await click(confirm());
  await vi.waitFor(() => expect(q("cleanup-summary")).not.toBeNull(), { timeout: 3000 });
  await settle();
  expect(max).toBe(1);
  expect(sent.filter((m) => !["worktree.status", "worktree.cached", "git.fetch", "worktree.cancel"].includes(m.type as string)).map((m) => m.type)).toEqual(["worker.remove", "worktree.remove", "worktree.remove"]);
  expect(q("cleanup-summary")!.textContent).toContain("Removed 2, skipped 1");
  expect(q("cleanup-summary")!.textContent).toContain("Changed since it was checked");
  expect(document.activeElement).toBe(q("cleanup-close"));
  expect(onDone).toHaveBeenCalledTimes(1);
  await click(q("cleanup-close"));
  expect(onClose).toHaveBeenCalled();
});

it("shows 'Nothing to clean up' for an empty scope", async () => {
  await open({ scope: { kind: "project", cwd: "/none" }, list: [] });
  expect(q("cleanup-dialog")!.textContent).toContain("Nothing to clean up");
  expect(confirm().disabled).toBe(true);
});
