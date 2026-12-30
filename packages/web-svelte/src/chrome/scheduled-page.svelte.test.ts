// @module-tag user-visible
import type { ScheduledRun, ScheduledTaskRow, ScheduleFeature, ScheduleSide, SessionState } from "@claude-ui/protocol";
import { nextRuns } from "@claude-ui/protocol/schedule";
import { browserZone, timeText } from "@web/schedule-form.ts";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import Page from "./scheduled-page.svelte";

const task = (id: string, over: Partial<ScheduledTaskRow> = {}): ScheduledTaskRow => ({
  id,
  name: `Task ${id}`,
  prompt: "Triage new issues",
  cwd: "/w/shop",
  target: { kind: "main" },
  schedule: { kind: "cron", expr: "0 9 * * *" },
  timeZone: browserZone(),
  enabled: true,
  createdAt: 0,
  updatedAt: 0,
  from: 0,
  nextRuns: [],
  ...over,
});
const run = (id: string, over: Partial<ScheduledRun>): ScheduledRun => ({ id, due: 0, at: 0, trigger: "schedule", outcome: "finished", ...over });

type Msg = { type: string; taskId?: string; task?: Partial<ScheduledTaskRow>; patch?: Partial<ScheduledTaskRow> };
/** The daemon: an in-memory task list; `replies` overrides one message type. */
function daemon(tasks: ScheduledTaskRow[], o: { runs?: ScheduledRun[]; features?: ScheduleFeature[]; sides?: ScheduleSide[] } = {}) {
  const d = {
    tasks,
    sent: [] as Msg[],
    replies: {} as Record<string, (m: Msg) => unknown>,
    request: async (m: unknown): Promise<unknown> => {
      const msg = m as Msg;
      d.sent.push(msg);
      if (d.replies[msg.type]) return d.replies[msg.type]!(msg);
      if (msg.type === "schedule.list") return { tasks: [...d.tasks], features: o.features ?? [], ...(o.sides && { sides: o.sides }) };
      if (msg.type === "schedule.history") return { runs: o.runs ?? [] };
      if (msg.type === "git.status") return { status: {} };
      if (msg.type === "schedule.create") {
        const t = task("new", { ...msg.task, nextRuns: [Date.parse("2030-01-02T07:30:00")] });
        d.tasks.push(t);
        return { task: t };
      }
      if (msg.type === "schedule.delete") d.tasks = d.tasks.filter((x) => x.id !== msg.taskId);
      return {};
    },
  };
  return d;
}

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
const open = vi.fn<(id: string) => void>();
async function render(d: ReturnType<typeof daemon>, over: Record<string, unknown> = {}) {
  const props = $state({
    active: true,
    rev: 0,
    connected: true,
    request: d.request,
    projects: ["/w/shop"],
    defaultProject: "/w/shop",
    sessionState: (() => undefined) as (id: string) => SessionState | undefined,
    sessions: () => [{ id: "s1", title: "Mine" }],
    sessionTitle: (id: string) => (id === "s1" ? "Mine" : undefined),
    onOpenSession: open,
    awake: { supported: true, on: true },
    onAwakeSettings: () => {},
    onOpenProject: () => {},
    toast: () => {},
    run: { engines: () => ["claude"], defaultEngine: () => "claude", models: () => [], loadModels: () => {}, modes: () => ["default"], caps: () => ({}) },
    ...over,
  });
  app = mount(Page, { target: document.body, props: props as never });
  await settle();
  return props;
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const click = async (id: string) => (q(id)!.click(), await settle());
const field = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
const type = async (id: string, value: string) => {
  field(id).value = value;
  field(id).dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
const changes = (d: ReturnType<typeof daemon>) => d.sent.filter((m) => m.type === "schedule.create" || m.type === "schedule.update" || m.type === "schedule.delete");

describe("Scheduled page", () => {
  it("creates a daily task and lists it with the daemon's next run", async () => {
    const d = daemon([]);
    await render(d);
    expect(q("scheduled-empty")).not.toBeNull();
    await click("scheduled-new");
    expect(document.activeElement).toBe(field("schedule-name"));
    await type("schedule-name", "Morning");
    await type("schedule-prompt", "Reply with ok");
    await type("schedule-time", "07:30");
    const next = nextRuns({ kind: "cron", expr: "30 7 * * *" }, browserZone(), Date.now(), 3).map((ms) => timeText(ms, browserZone(), Date.now()));
    expect(q("scheduled-preview")!.textContent!.trim()).toBe(`Next: ${next.join(", ")}`);
    await click("scheduled-save");
    expect(changes(d)).toMatchObject([{ type: "schedule.create", task: { schedule: { kind: "cron", expr: "30 7 * * *" }, cwd: "/w/shop" } }]);
    expect(q("scheduled-row-next")!.textContent).toContain("07:30");
  });

  it("an ask without a task or session opens an empty form (GH-1476)", async () => {
    await render(daemon([], { features: ["sessionTarget", "endTime"] }), { asked: { n: 1 } });
    expect(field("schedule-name").value).toBe("");
  });

  it("opens the form for a session and saves it without engine or mode, also in a folder without git", async () => {
    const d = daemon([], { features: ["sessionTarget", "endTime"] });
    d.replies["git.status"] = () => ({});
    await render(d, { asked: { n: 1, session: { id: "s1", cwd: "/w/shop" } } });
    expect(field("schedule-target-session").checked).toBe(true);
    expect(field("schedule-session").textContent).toContain("Mine");
    expect(q("schedule-session-settings")).not.toBeNull();
    expect(document.querySelector("#schedule-mode, #schedule-engine")).toBeNull();
    await type("schedule-name", "Watch");
    await type("schedule-prompt", "Look again");
    await click("scheduled-save");
    expect(changes(d)).toMatchObject([{ type: "schedule.create", task: { target: { kind: "session", sessionId: "s1" }, cwd: "/w/shop" } }]);
    expect(Object.keys(changes(d)[0]!.task!)).not.toContain("mode");
  });

  it("creates a task that runs in the Assistant without a project, and says so", async () => {
    const d = daemon([], { features: ["sessionTarget"] });
    await render(d, { projects: [], defaultProject: undefined, assistantCwd: "/cfg/assistant", asked: { n: 1 } });
    expect(document.getElementById("schedule-project")!.textContent).toContain("Assistant");
    expect(document.querySelector('[data-testid="schedule-target-worktree"]')).toBeNull();
    await type("schedule-name", "PR check");
    await type("schedule-prompt", "Check the open pull requests of shop and billing");
    await click("scheduled-save");
    expect(changes(d)).toMatchObject([{ type: "schedule.create", task: { cwd: "/cfg/assistant", target: { kind: "main" } } }]);
    expect(q("scheduled-task")!.textContent).toContain("New Assistant session");
  });

  it("a move to the Assistant drops what it cannot run with", async () => {
    const d = daemon([task("a", { target: { kind: "worktree" }, engine: "codex" })]);
    d.replies["schedule.update"] = () => ({ task: task("a", { cwd: "/cfg/assistant" }) });
    await render(d, { assistantCwd: "/cfg/assistant" });
    await click("scheduled-row");
    await click("scheduled-edit");
    q("schedule-project-select")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await settle();
    const option = q("schedule-project-/cfg/assistant")!;
    for (const type of ["pointermove", "pointerdown", "pointerup", "click"]) option.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    await settle();
    await click("scheduled-save");
    expect(changes(d)).toMatchObject([{ type: "schedule.update", patch: { cwd: "/cfg/assistant", target: { kind: "main" }, engine: null } }]);
  });

  it("shows why a task was paused, and its session", async () => {
    await render(daemon([task("a", { enabled: false, target: { kind: "session", sessionId: "s1" }, pauseReason: { code: "session_archived", message: "x" } })]));
    expect(q("scheduled-pause-reason")!.textContent).toContain("Paused: The session is archived");
    await click("scheduled-target-session");
    expect(open).toHaveBeenLastCalledWith("s1");
  });

  it("an invalid cron expression is shown at its field and is not sent", async () => {
    const d = daemon([task("a", { schedule: { kind: "cron", expr: "*/7 * * * *" } })]);
    await render(d);
    await click("scheduled-edit");
    await type("schedule-expr", "99 * * * *");
    await click("scheduled-save");
    const input = field("schedule-expr");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = input.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent ?? "");
    expect(described.join(" ")).toContain("Not a valid schedule");
    expect(document.activeElement).toBe(input);
    expect(changes(d)).toEqual([]);
  });

  it("a press on Save or Cancel leaves the field focused, so its error cannot move the button away", { tags: ["regression"] }, async () => {
    await render(daemon([]));
    await click("scheduled-new");
    for (const id of ["scheduled-save", "scheduled-cancel"]) expect(q(id)!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))).toBe(false);
  });

  it("shows a refusal of the daemon at the field it belongs to", async () => {
    const d = daemon([]);
    d.replies["schedule.create"] = () => Promise.reject(Object.assign(new Error("A new worktree needs a git repository"), { code: "not_git" }));
    await render(d);
    await click("scheduled-new");
    await type("schedule-name", "n");
    await type("schedule-prompt", "p");
    await click("scheduled-save");
    expect(q("schedule-target-error")!.textContent).toContain("needs a git repository");
  });

  it("goes back to the list on Cancel when the form was opened from it, and keeps the focus on the page", async () => {
    await render(daemon([]));
    await click("scheduled-new");
    await click("scheduled-cancel");
    await new Promise((r) => requestAnimationFrame(r));
    expect(document.activeElement).toBe(q("scheduled-new"));
    unmount(app!);
    document.body.innerHTML = "";
    await render(daemon([task("a")]));
    await click("scheduled-new");
    await click("scheduled-cancel");
    expect(q("scheduled-list")!.className).not.toContain("@max-2xl:hidden");
  });

  it("brings a refusal without a field into view", async () => {
    const d = daemon([]);
    d.replies["schedule.create"] = () => Promise.reject(new Error("At most 100 tasks"));
    await render(d);
    await click("scheduled-new");
    await type("schedule-name", "n");
    await type("schedule-prompt", "p");
    await click("scheduled-save");
    expect(document.activeElement).toBe(q("scheduled-form-error"));
  });

  it("offers no worktree for a folder without git", async () => {
    const d = daemon([]);
    d.replies["git.status"] = () => ({ status: null });
    await render(d);
    await click("scheduled-new");
    expect(field("schedule-target-worktree").disabled).toBe(true);
    expect(q("schedule-target-reason")!.textContent).toContain("not a git repository");
  });

  it("follows a change made elsewhere, keeps an open form and drops a late older reply", async () => {
    const d = daemon([task("a")]);
    const props = await render(d);
    await click("scheduled-edit");
    await type("schedule-name", "Unsaved");
    let release!: (v: unknown) => void;
    d.replies["schedule.list"] = () => new Promise((r) => (release = r));
    props.rev = 1;
    await settle();
    const late = release;
    delete d.replies["schedule.list"];
    d.tasks = [task("a", { name: "Renamed elsewhere" })];
    props.rev = 2;
    await settle();
    late({ tasks: [task("a", { name: "Old" })], features: [] });
    await settle();
    expect(q("scheduled-row")!.textContent).toContain("Renamed elsewhere");
    expect(field("schedule-name").value).toBe("Unsaved");
    await click("scheduled-row");
    expect(q("scheduled-discard-dialog")).not.toBeNull();
  });

  it("asks before it deletes", async () => {
    const d = daemon([task("a")]);
    await render(d);
    await click("scheduled-delete");
    expect(changes(d)).toEqual([]);
    await click("scheduled-delete-confirm");
    expect(changes(d)).toEqual([{ type: "schedule.delete", taskId: "a" }]);
    expect(q("scheduled-empty")).not.toBeNull();
    await new Promise((r) => requestAnimationFrame(r));
    expect(document.activeElement).toBe(q("scheduled-new"));
  });

  it("keeps an action's error and result with its own task", { tags: ["regression"] }, async () => {
    const d = daemon([task("a"), task("b"), task("c")]);
    let fail!: (e: Error) => void;
    let done!: () => void;
    d.replies["schedule.run"] = () => new Promise((_, r) => (fail = r));
    d.replies["schedule.delete"] = () => new Promise((r) => (done = () => ((d.tasks = d.tasks.filter((x) => x.id !== "a")), r({}))));
    await render(d);
    const pick = async (id: string) => (document.querySelector<HTMLElement>(`[data-task-id="${id}"]`)!.click(), await settle());
    await click("scheduled-run");
    await pick("b");
    fail(new Error("boom a"));
    await settle();
    expect(q("scheduled-action-error")).toBeNull();
    await pick("a");
    await click("scheduled-delete");
    await click("scheduled-delete-confirm");
    await pick("c");
    done();
    await settle();
    expect(q("scheduled-task")!.querySelector("h2")!.textContent).toBe("Task c");
  });

  it("tells why a run was skipped, failed, caught up or ended in a way it does not know, and opens its session", async () => {
    const runs = [
      run("1", { outcome: "skipped", reason: { code: "run_active", message: "raw" } }),
      run("2", { outcome: "failed", reason: { code: "folder_gone", message: "The folder is gone: /w/shop" } }),
      run("3", { trigger: "catchup", sessionId: "s3", reason: { code: "missed", message: "raw" } }),
      run("4", { outcome: "exploded" as never, reason: { code: "new_code", message: "Something new happened" } }),
    ];
    await render(daemon([task("a")], { runs }));
    const records = all("scheduled-run-record").map((r) => r.textContent);
    expect(records[0]).toContain("The previous run was still active");
    expect(records[1]).toContain("The folder is gone: /w/shop");
    expect(records[2]).toContain("The scheduled time was missed");
    expect(records[2]).toContain("Catch-up");
    expect(records[3]).toContain("Something new happened");
    await click("scheduled-history-open");
    expect(open).toHaveBeenCalledWith("s3");
  });

  it("says Needs you while the session of the active run waits for input", async () => {
    await render(daemon([task("a", { active: run("1", { outcome: "running", sessionId: "s1" }) })]), { sessionState: () => "needs_input" });
    expect(q("scheduled-row")!.dataset.state).toBe("needs_you");
    expect(q("scheduled-run")!.getAttribute("aria-disabled")).toBe("true");
  });

  it.each([
    [[], null, null],
    [["checkCommand"], true, null],
    [["checkCommand", "permissionTimeout"], true, true],
  ] as const)("shows the advanced fields only for the features %j", async (features, check, timeout) => {
    await render(daemon([], { features: [...features] }));
    await click("scheduled-new");
    if (features.length) await click("scheduled-advanced");
    expect(!!field("schedule-check") || null).toBe(check);
    expect(!!field("schedule-timeout") || null).toBe(timeout);
  });

  it.each([
    [{ supported: true, on: false }, true],
    [{ supported: true, on: true }, false],
    [{ supported: false, on: false }, false],
  ])("links to Keep computer awake for %j: %s", async (awake, shown) => {
    await render(daemon([]), { awake });
    expect(!!q("scheduled-awake")).toBe(shown);
  });

  const side = (o: Partial<ScheduleSide> = {}): ScheduleSide => ({ side: "ssh:dev", label: "SSH: dev", state: "ready", features: [], ...o });
  const onSides = { projects: ["/w/shop", "/s/app", "/o/app"], sideOf: (cwd: string) => (cwd.startsWith("/s/") ? "ssh:dev" : cwd.startsWith("/o/") ? "ssh:old" : "local") };

  it("a Side's task shows its computer and its actions", async () => {
    await render(daemon([task("a", { side: "ssh:dev", cwd: "/s/app" })], { sides: [side()] }), onSides);
    expect(q("scheduled-row-where")!.textContent).toContain("SSH: dev");
    expect(q("scheduled-side")!.textContent).toContain("SSH: dev");
    expect(q("scheduled-run")).not.toBeNull();
  });

  it("a task of a disconnected Side is dated and read-only, Connect asks for the connection", async () => {
    const connect = vi.fn();
    const d = daemon([task("a", { side: "ssh:dev", cwd: "/s/app", last: run("r", { at: 1 }) })], { sides: [side({ state: "offline", asOf: Date.now() })] });
    await render(d, { ...onSides, connect });
    expect(q("scheduled-offline")!.textContent).toContain("Not connected · as of");
    expect(q("scheduled-row-offline")!.textContent).toContain("Not connected · as of");
    expect(["scheduled-run", "scheduled-toggle", "scheduled-edit", "scheduled-delete"].map(q)).toEqual([null, null, null, null]);
    expect(d.sent.map((m) => m.type)).not.toContain("schedule.history");
    await click("scheduled-connect");
    expect(connect).toHaveBeenCalledWith("ssh:dev");
  });

  it("keeps the keyboard focus in the task when Connect goes away", { tags: ["regression"] }, async () => {
    const d = daemon([task("a", { side: "ssh:dev", cwd: "/s/app" })], { sides: [side({ state: "offline", asOf: Date.now() })] });
    const props = await render(d, onSides);
    q("scheduled-connect")!.focus();
    d.replies["schedule.list"] = () => ({ tasks: d.tasks, features: [], sides: [side()] });
    props.rev = 1;
    await settle();
    expect(q("scheduled-run")).not.toBeNull();
    expect(document.activeElement?.textContent?.trim()).toBe("Task a");
  });

  it("the form creates on the Side of the project and names its idle limit; a too old Side cannot be saved", async () => {
    const d = daemon([], { sides: [side({ attachStarted: true }), side({ side: "ssh:old", label: "SSH: old", state: "old" })] });
    await render(d, { ...onSides, defaultProject: "/s/app" });
    await click("scheduled-new");
    expect(document.querySelector("form")!.textContent).toContain("Claude UI on SSH: dev stops when it is idle");
    await type("schedule-name", "n");
    await type("schedule-prompt", "p");
    await click("scheduled-save");
    expect(changes(d)).toMatchObject([{ type: "schedule.create", side: "ssh:dev", task: { cwd: "/s/app" } }]);
    unmount(app!);
    document.body.innerHTML = "";
    const old = daemon([], { sides: [side({ side: "ssh:old", label: "SSH: old", state: "old" })] });
    await render(old, { ...onSides, defaultProject: "/o/app" });
    await click("scheduled-new");
    expect(document.querySelector("form")!.textContent).toContain("Update Claude UI there");
    await type("schedule-name", "n");
    await type("schedule-prompt", "p");
    await click("scheduled-save");
    expect(changes(old)).toEqual([]);
  });
});
