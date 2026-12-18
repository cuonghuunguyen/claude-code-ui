// @module-tag user-visible
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BranchRow, JiraTicket } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import { resetPageForTests } from "@web/recommendations.ts";
import CreateWorktreeDialog from "./create-worktree-dialog.svelte";
import { click, q, render, settle, typeInto } from "./dialogs-test-utils.svelte";

const R = "/home/u/repo";
const BRANCHES: BranchRow[] = [
  { name: "main", local: true, remote: "refs/remotes/origin/main", worktree: R },
  { name: "feat/remote", local: false, remote: "refs/remotes/origin/feat/remote" },
  { name: "busy", local: true, worktree: `${R}/.claude/worktrees/busy` },
  { name: "feature/PRJ-2-old-try", local: false, remote: "refs/remotes/origin/feature/PRJ-2-old-try" },
];
const TICKETS: JiraTicket[] = [
  { key: "PRJ-1", type: "Bug", summary: "Login fails on Safari", status: "In Progress" },
  { key: "PRJ-2", type: "Story", summary: "Dark mode", status: "To Do" },
];

let view: ReturnType<typeof render> | undefined;
beforeEach(() => resetPageForTests());
afterEach(() => {
  view?.unmount();
  localStorage.clear();
});

async function mount(o: { jira?: boolean; fetchError?: string; createError?: string } = {}) {
  const calls: Request[] = [];
  const request = vi.fn(async (m: Request) => {
    calls.push(m);
    if (m.type === "worktree.branches") return { branches: BRANCHES, defaultBase: "origin/main", ...(m.fetch && (o.fetchError ? { fetchError: o.fetchError } : { fetched: true })) };
    if (m.type === "settings.get") return { settings: { jira: o.jira ? { url: "https://acme.atlassian.net", email: "a@b.c", template: "{type}/{key}-{summary}", jql: "" } : { url: "", email: "", template: "{type}/{key}-{summary}" } }, jiraToken: !!o.jira };
    if (m.type === "jira.search") return { tickets: TICKETS };
    if (m.type === "worktree.create") {
      if (o.createError) throw new Error(o.createError);
      const branch = "branch" in m && m.branch ? m.branch : (m.checkout ?? "").replace(/^refs\/(heads|remotes\/origin)\//, "");
      return { path: `${R}/.claude/worktrees/${branch.replaceAll("/", "-")}`, branch };
    }
    throw new Error(`unexpected ${m.type}`);
  });
  const onCreated = vi.fn();
  const onClose = vi.fn();
  const onJiraSettings = vi.fn();
  view?.unmount();
  view = render(CreateWorktreeDialog, { project: R, request, onClose, onCreated, onJiraSettings });
  await settle();
  return { calls, onCreated, onClose, onJiraSettings };
}
const confirm = () => q<HTMLButtonElement>("create-worktree-confirm")!;

it("Name: the normalized branch and its folder show live; Create sends the branch; empty disables Create", async () => {
  const { calls, onCreated } = await mount();
  expect(q("create-worktree-tab-name")!.getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(q("create-worktree-name"));
  expect(confirm().disabled).toBe(true);
  await typeInto(q<HTMLInputElement>("create-worktree-name"), "Fix Login Ü");
  expect(q("create-worktree-branch")!.textContent).toBe("fix-login-u");
  expect(q("create-worktree-folder")!.textContent).toBe(".claude/worktrees/fix-login-u");
  await typeInto(q<HTMLInputElement>("create-worktree-name"), "feat/x");
  expect(q("create-worktree-folder")!.textContent).toBe(".claude/worktrees/feat-x");
  await typeInto(q<HTMLInputElement>("create-worktree-name"), "???");
  expect(confirm().disabled).toBe(true);
  await typeInto(q<HTMLInputElement>("create-worktree-name"), "feat/x");
  await click(confirm());
  expect(calls.find((c) => c.type === "worktree.create")).toEqual({ type: "worktree.create", cwd: R, branch: "feat/x" });
  expect(onCreated).toHaveBeenCalledWith(R, { path: `${R}/.claude/worktrees/feat-x`, branch: "feat/x" });
});

it("a daemon error shows in the modal, which stays open", async () => {
  const { onCreated } = await mount({ createError: "Branch x already exists" });
  await typeInto(q<HTMLInputElement>("create-worktree-name"), "x");
  await click(confirm());
  expect(q("banner-error")!.textContent?.trim()).toBe("Branch x already exists");
  expect(onCreated).not.toHaveBeenCalled();
  expect(q("create-worktree")).not.toBeNull();
});

it("Branch: rows with Local / Remote, a branch in another worktree is disabled, the filter narrows, a remote one checks out", async () => {
  const { calls, onCreated } = await mount();
  await click(q("create-worktree-tab-branch"));
  expect(document.activeElement).toBe(q("create-worktree-filter"));
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="create-worktree-branch-row"]')];
  expect(rows().map((r) => r.textContent?.replace(/\s+/g, " ").trim())).toEqual(["main in worktree repo", "feat/remote Remote", "busy in worktree busy", "feature/PRJ-2-old-try Remote"]);
  expect(rows()[0]!.getAttribute("aria-disabled")).toBe("true");
  await click(rows()[0]!);
  expect(confirm().disabled).toBe(true);
  await typeInto(q<HTMLInputElement>("create-worktree-filter"), "REMOTE");
  expect(rows().map((r) => r.dataset.name)).toEqual(["feat/remote"]);
  await click(rows()[0]!);
  expect(q("create-worktree-folder")!.textContent).toBe(".claude/worktrees/feat-remote");
  await click(confirm());
  expect(calls.find((c) => c.type === "worktree.create")).toEqual({ type: "worktree.create", cwd: R, checkout: "refs/remotes/origin/feat/remote" });
  expect(onCreated).toHaveBeenCalled();
  expect(localStorage.getItem("claude-ui.worktreeSource")).toBe("branch");
});

it("Branch: offline shows the local list with a hint", async () => {
  await mount({ fetchError: "could not read from remote" });
  await click(q("create-worktree-tab-branch"));
  expect(q("create-worktree-offline")!.textContent).toContain("Could not fetch from origin");
  expect(q("create-worktree-fetching")).toBeNull();
});

it("Ticket without Jira: a link to Settings › Jira", async () => {
  const { onJiraSettings } = await mount();
  await click(q("create-worktree-tab-ticket"));
  await click(q("create-worktree-jira-settings"));
  expect(onJiraSettings).toHaveBeenCalled();
});

it("Ticket with Jira: lists tickets; picking one proposes the branch name", async () => {
  await mount({ jira: true });
  expect(q("create-worktree-tab-ticket")!.getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(q("create-worktree-ticket-search"));
  const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="create-worktree-ticket-row"]')];
  expect(rows.map((r) => r.dataset.key)).toEqual(["PRJ-1", "PRJ-2"]);
  await click(rows[0]!);
  expect(q<HTMLInputElement>("create-worktree-ticket-branch")!.value).toBe("bugfix/PRJ-1-login-fails-on-safari");
});

it("Base picker lists local and remote branches with the default first; the choice goes with Create", async () => {
  const { calls } = await mount();
  expect(q("create-worktree-base")!.textContent).toContain("Default (origin/main)");
  const trigger = q("create-worktree-base")!;
  trigger.focus();
  trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await settle();
  const opts = [...document.querySelectorAll("[role=option]")].map((o) => o.textContent?.trim());
  expect(opts).toEqual(["Default (origin/main)", "main", "busy", "origin/main", "origin/feat/remote", "origin/feature/PRJ-2-old-try"]);
  const item = q("create-worktree-base-refs/remotes/origin/feat/remote")!;
  item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  item.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  item.click();
  await settle();
  expect(q("create-worktree-base")!.textContent).toContain("origin/feat/remote");
  await typeInto(q<HTMLInputElement>("create-worktree-name"), "x");
  await click(confirm());
  expect(calls.find((c) => c.type === "worktree.create")).toMatchObject({ branch: "x", base: "refs/remotes/origin/feat/remote" });
});
