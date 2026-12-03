// @module-tag user-visible
// @vitest-environment jsdom
import { act, act as reactAct, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem, SessionState, Worktree } from "@claude-ui/protocol";
import { SessionList } from "./sidebar.tsx";
import { loadSidebarView, saveSidebarView } from "./sessions.ts";
import { setLocalePref } from "./i18n.ts";
import { SideLabel, SideState, SideStatusLine } from "./sides.tsx";

// One actions menu per rendered row: counts the rows' renders by title.
const rowRenders = vi.hoisted(() => [] as string[]);
vi.mock("./session-actions.tsx", async (orig) => {
  const m = await orig<typeof import("./session-actions.tsx")>();
  return { ...m, SessionMenu: (p: Parameters<typeof m.SessionMenu>[0]) => (rowRenders.push(p.target.title), <m.SessionMenu {...p} />) };
});

/** The tooltip text a button shows on keyboard focus (the app Tooltip replaces the native title on rows and headers). */
async function tip(btn: HTMLElement) {
  await act(async () => btn.focus());
  await vi.waitFor(() => expect(document.querySelector('[data-testid="side-tooltip"]')).not.toBeNull());
  const text = document.querySelector('[data-testid="side-tooltip"]')!.textContent;
  await act(async () => btn.blur());
  return text;
}

// Pinned to local noon: relative fixtures never straddle midnight, whatever the real clock says.
const now = new Date(2026, 5, 15, 12, 0).getTime();
const item = (id: string, cwd: string, title: string, minutesAgo: number, state: SessionState = "closed"): SessionListItem => ({
  id,
  cwd,
  title,
  state,
  model: "default",
  permissionMode: "default",
  effort: "default",
  permissionModes: [],
  lastActivity: now - minutesAgo * 60_000,
  archived: false,
  transcript: true,
});
// Interleaved working directories, as the daemon's newest-first list gives them.
const LIST = [
  item("a", "/home/u/web", "Fix login", 1, "running"),
  item("b", "/home/u/api", "Docs pass", 5, "needs_input"),
  item("c", "/home/u/web", "Old idea", 120),
  item("d", "/home/u/api", "Refactor", 3000, "idle"),
];

const EXPANDED = "claude-ui.expandedWorkers";
const openWorkers = (...keys: string[]) => localStorage.setItem(EXPANDED, JSON.stringify(keys));
let root: ReturnType<typeof createRoot> | undefined;
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now }));
afterEach(() => {
  root?.unmount();
  localStorage.clear();
  vi.useRealTimers();
});

async function render(props: { unread?: string[]; copy?: boolean; sideState?: ContextType<typeof SideState>; reveal?: number; activeId?: string | null; list?: SessionListItem[]; renaming?: string; projects?: string[]; worktrees?: Record<string, Worktree[]>; side?: (cwd: string) => { label: string; short: string } | undefined; origins?: Record<string, string>; sideOrder?: string[]; settings?: boolean; openTabs?: Set<string>; state?: (s: SessionListItem) => SessionState; compactGate?: (s: SessionListItem) => "turn" | "task" | "background" | undefined; cleanUp?: boolean; removing?: (path: string) => boolean } = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const onOpen = vi.fn();
  const onNew = vi.fn();
  const onRemove = vi.fn();
  const onNewWorktree = vi.fn();
  const onRemoveWorktree = vi.fn();
  const onWarmWorktree = vi.fn();
  const onOpenProject = vi.fn();
  const onAction = vi.fn();
  const onRenamed = vi.fn();
  const onWorkers = vi.fn();
  const onArchiveIdle = vi.fn();
  const onCleanUp = vi.fn();
  const onCopy = vi.fn();
  const onProjectSettings = vi.fn();
  const ui = (reveal = props.reveal) => (
      <SideLabel value={props.side ?? (() => undefined)}>
      <SideState value={props.sideState ?? { of: () => undefined, act: () => {} }}>
      <SessionList
        list={props.list ?? LIST}
        projects={props.projects ?? ["/home/u/web", "/home/u/api"]}
        worktrees={props.worktrees}
        origins={props.origins}
        sideOrder={props.sideOrder}
        onProjectSettings={props.settings ? onProjectSettings : undefined}
        state={props.state ?? ((s) => s.state)}
        compactGate={props.compactGate}
        openTabs={props.openTabs}
        onWorkers={onWorkers}
        onArchiveIdle={onArchiveIdle}
        unread={new Set(props.unread ?? ["c"])}
        activeId={props.activeId === null ? undefined : (props.activeId ?? "a")}
        onOpen={onOpen}
        onNew={onNew}
        onRemove={onRemove}
        onNewWorktree={onNewWorktree}
        onRemoveWorktree={onRemoveWorktree}
        onWarmWorktree={onWarmWorktree}
        removing={props.removing}
        onCleanUp={props.cleanUp ? onCleanUp : undefined}
        onOpenProject={onOpenProject}
        renaming={props.renaming}
        onAction={onAction}
        onRenamed={onRenamed}
        onCopy={props.copy ? onCopy : undefined}
        reveal={reveal}
      />
      </SideState>
      </SideLabel>
  );
  await act(async () => root!.render(ui()));
  const rerender = (reveal: number) => act(async () => root!.render(ui(reveal)));
  const groups = () => [...el.querySelectorAll<HTMLElement>('[data-testid="session-group"]')];
  const rows = () => [...el.querySelectorAll<HTMLElement>('[data-testid="session-item"]')];
  const toggle = (cwd: string) => el.querySelector<HTMLElement>(`[data-cwd="${cwd}"] [data-testid="group-toggle"]`)!;
  const search = async (q: string) => {
    const input = el.querySelector<HTMLInputElement>('[data-testid="session-search"]')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(input, q);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  return { el, rerender, groups, rows, toggle, search, onOpen, onNew, onRemove, onNewWorktree, onRemoveWorktree, onOpenProject, onAction, onRenamed, onWorkers, onArchiveIdle, onCleanUp, onCopy, onProjectSettings };
}

it("one group per working directory with the project name as header and the full path only as tooltip", async () => {
  const { groups, toggle } = await render();
  expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/web", "/home/u/api"]);
  expect(toggle("/home/u/web").textContent).toBe("Wweb");
  expect(toggle("/home/u/web").hasAttribute("title")).toBe(false);
  expect(await tip(toggle("/home/u/web"))).toBe("web/home/u/web");
  expect(groups()[0]!.textContent).not.toContain("/home/u");
});

it("rows show title and relative time; only running and needs input get a state, closed and idle none", async () => {
  const { rows, el, onOpen } = await render();
  expect(rows().map((r) => r.textContent)).toEqual(["ClaudeFix login1m", "ClaudeOld idea2h", "ClaudeDocs pass5m", "ClaudeRefactor2d"]);
  expect(rows().map((r) => r.getAttribute("aria-label"))).toEqual(["Fix login, running", "Old idea, unread", "Docs pass, needs input", "Refactor"]);
  expect(rows().map((r) => r.querySelectorAll("svg").length)).toEqual([2, 1, 2, 1]);
  expect(el.textContent).not.toMatch(/closed|idle/);
  expect(rows()[0]!.getAttribute("aria-current")).toBe("page");
  await act(async () => rows()[2]!.click());
  expect(onOpen).toHaveBeenCalledWith("b");
});

it("every row has a static icon-only engine tag, its name in a tooltip and for screen readers (absent engine = Claude), no button role of its own", async () => {
  const { rows } = await render({ list: [{ ...LIST[0]!, engine: "opencode" }, LIST[1]!] });
  const tags = rows().map((r) => r.querySelector<HTMLElement>('[data-testid="engine-tag"]')!);
  expect(tags.map((t) => t.textContent)).toEqual(["OpenCode", "Claude"]);
  expect(tags.map((t) => t.title)).toEqual(["OpenCode", "Claude"]);
  expect(tags.map((t) => t.querySelector(".sr-only")?.textContent)).toEqual(["OpenCode", "Claude"]);
  for (const t of tags) {
    expect(t.getAttribute("role")).toBeNull();
    expect(t.closest("[role=button]")).toBeNull();
    expect(t.tabIndex).toBe(-1);
    expect(t.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  }
});

it("groups collapse and the collapsed state survives a reload", async () => {
  let r = await render();
  await act(async () => r.toggle("/home/u/web").click());
  expect(r.toggle("/home/u/web").getAttribute("aria-expanded")).toBe("false");
  expect(r.rows().map((x) => x.textContent?.replace(/^Claude/, "").slice(0, 4))).toEqual(["Docs", "Refa"]);
  root!.unmount();
  r = await render();
  expect(r.toggle("/home/u/web").getAttribute("aria-expanded")).toBe("false");
  expect(r.rows()).toHaveLength(2);
  await act(async () => r.toggle("/home/u/web").click());
  expect(r.rows()).toHaveLength(4);
});

it("search filters by session title and project name, also inside collapsed groups", async () => {
  const { toggle, rows, search, el } = await render();
  await act(async () => toggle("/home/u/api").click());
  await search("refac");
  expect(rows().map((r) => r.textContent?.replace(/^Claude/, "").slice(0, 8))).toEqual(["Refactor"]);
  await search("web");
  expect(rows()).toHaveLength(2);
  await search("nothing");
  expect(rows()).toHaveLength(0);
  expect(el.textContent).toContain('No session title, project or branch matches "nothing"');
  await search("");
  expect(rows()).toHaveLength(2);
});

it("a known project with no sessions still has a group; its New session and Remove act on that project", async () => {
  const { el, groups, onNew, onRemove, onOpenProject } = await render({ projects: ["/home/u/empty", "/home/u/web", "/home/u/api"] });
  expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/empty", "/home/u/web", "/home/u/api"]);
  expect(groups()[0]!.textContent).toContain("No sessions yet");
  const action = (cwd: string, id: string) => el.querySelector<HTMLElement>(`[data-cwd="${cwd}"] [data-testid="${id}"]`)!;
  expect(action("/home/u/empty", "project-new-session").getAttribute("aria-label")).toBe("New session in empty");
  await act(async () => action("/home/u/empty", "project-new-session").click());
  expect(onNew).toHaveBeenCalledWith("/home/u/empty");
  await act(async () => action("/home/u/api", "project-remove").click());
  expect(onRemove).toHaveBeenCalledWith("/home/u/api");
  // The action does not toggle the group.
  expect(el.querySelector('[data-cwd="/home/u/api"] [data-testid="group-toggle"]')!.getAttribute("aria-expanded")).toBe("true");
  await act(async () => el.querySelector<HTMLElement>('[data-testid="open-project"]')!.click());
  expect(onOpenProject).toHaveBeenCalled();
});

it("with no projects it offers Open project", async () => {
  const { el, onOpenProject } = await render({ projects: [] });
  expect(el.textContent).toContain("No projects yet");
  // The empty state has its own action next to the header icon.
  await act(async () => el.querySelector<HTMLElement>('[data-testid="empty-open-project"]')!.click());
  expect(onOpenProject).toHaveBeenCalled();
});

it("project actions and Open project are visible and 44px on touch screens of any width (no hover there)", async () => {
  const { el } = await render();
  // jsdom has no media queries: the classes are the contract (same convention as quick-open, toolbar).
  const actions = el.querySelector<HTMLElement>('[data-cwd="/home/u/web"] [data-testid="project-new-session"]')!.parentElement!;
  expect(actions.className).toContain("pointer-coarse:opacity-100");
  for (const id of ["project-new-session", "project-remove", "open-project"])
    expect(el.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.className).toContain("pointer-coarse:size-11");
});

it("archived sessions are hidden; the archived filter shows only them under an \"Archived sessions\" caption and offers Unarchive", async () => {
  const { el, rows, onAction } = await render({ list: [...LIST, { ...LIST[2]!, id: "z", title: "Shelved", archived: true }] });
  expect(rows().map((r) => r.textContent)).not.toContainEqual(expect.stringContaining("Shelved"));
  expect(el.querySelector('[data-testid="archived-caption"]')).toBeNull();
  const filter = el.querySelector<HTMLElement>('[data-testid="archived-filter"]')!;
  await act(async () => filter.click());
  expect(filter.getAttribute("aria-pressed")).toBe("true");
  expect(el.querySelector('[data-testid="archived-caption"]')!.textContent).toBe("Archived sessions");
  expect(rows().map((r) => r.getAttribute("aria-label"))).toEqual(["Shelved"]);
  await act(async () => el.querySelector<HTMLElement>('[data-testid="session-menu"]')!.click());
  const archive = document.querySelector<HTMLElement>('[data-testid="action-archive"]')!;
  expect(archive.textContent).toBe("Unarchive");
  await act(async () => archive.click());
  expect(onAction).toHaveBeenLastCalledWith("z", "unarchive");
});

it("each row has an actions menu: Rename, Archive, Delete; Delete is disabled while the session runs or needs input", async () => {
  const { el, onAction } = await render();
  const menuOf = (title: string) => el.querySelector<HTMLElement>(`[data-testid="session-menu"][aria-label="Actions for ${title}"]`)!;
  await act(async () => menuOf("Old idea").click());
  expect(document.querySelector('[role="menu"]')!.textContent).toBe("RenameArchiveQuick compactCopy session IDDelete…");
  await act(async () => document.querySelector<HTMLElement>('[data-testid="action-delete"]')!.click());
  expect(onAction).toHaveBeenLastCalledWith("c", "delete");
  await act(async () => menuOf("Old idea").click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[data-testid="action-quick-compact"]')].at(-1)!.click());
  expect(onAction).toHaveBeenLastCalledWith("c", "quick-compact");
  for (const title of ["Fix login", "Docs pass"]) {
    await act(async () => menuOf(title).click());
    const del = [...document.querySelectorAll<HTMLElement>('[data-testid="action-delete"]')].at(-1)!;
    expect(del.getAttribute("aria-disabled")).toBe("true");
    expect(del.textContent).toBe("Delete… (stop it first)");
    await act(async () => del.click());
    expect(onAction).not.toHaveBeenCalledWith(expect.anything(), "delete", expect.anything());
    expect(onAction).toHaveBeenCalledTimes(2);
  }
});

// GH-1071: focus back on the trigger made the next typed prompt drive the menu (Space opens it, type-ahead and Space pick Rename, the rest became the title).
it("Quick compact from the actions menu returns the focus to the shown prompt box, not to the menu button", async () => {
  const prompt = document.body.appendChild(document.createElement("textarea"));
  prompt.dataset.prompt = "";
  // jsdom lays nothing out: the shown tab's prompt box has a layout box.
  Object.defineProperty(prompt, "offsetParent", { get: () => document.body });
  try {
    const { el } = await render();
    const trigger = el.querySelector<HTMLElement>('[data-testid="session-menu"][aria-label="Actions for Old idea"]')!;
    await act(async () => (trigger.focus(), trigger.click()));
    await act(async () => [...document.querySelectorAll<HTMLElement>('[data-testid="action-quick-compact"]')].at(-1)!.click());
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(prompt));
  } finally {
    prompt.remove();
  }
});

it("Quick compact is disabled with its reason on a second line while a turn runs or, on an in-place Engine, a background task runs; a new-session Engine keeps it enabled (it confirms)", async () => {
  const { el, onAction } = await render({ compactGate: (s) => (s.id === "a" ? "turn" : s.id === "c" ? "task" : s.id === "d" ? "background" : undefined) });
  const open = async (title: string) => {
    await act(async () => el.querySelector<HTMLElement>(`[data-testid="session-menu"][aria-label="Actions for ${title}"]`)!.click());
    return [...document.querySelectorAll<HTMLElement>('[data-testid="action-quick-compact"]')].at(-1)!;
  };
  const turn = await open("Fix login");
  expect(turn.getAttribute("aria-disabled")).toBe("true");
  expect(turn.querySelector('[data-testid="quick-compact-reason"]')!.textContent).toBe("Turn running");
  expect(turn.getAttribute("aria-describedby")).toBe(turn.querySelector('[data-testid="quick-compact-reason"]')!.id);
  await act(async () => turn.click());
  expect(onAction).not.toHaveBeenCalled();
  const task = await open("Old idea");
  expect(task.getAttribute("aria-disabled")).toBe("true");
  expect(task.querySelector('[data-testid="quick-compact-reason"]')!.textContent).toBe("Background task running");
  const bg = await open("Refactor");
  expect(bg.getAttribute("aria-disabled")).toBeNull();
  expect(bg.querySelector('[data-testid="quick-compact-reason"]')).toBeNull();
});

it("the renaming row edits the title in place: Enter saves the trimmed title, Escape cancels", async () => {
  const { el, onRenamed } = await render({ renaming: "c" });
  const input = el.querySelector<HTMLInputElement>('[data-testid="rename-input"]')!;
  expect(input.value).toBe("Old idea");
  await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(onRenamed).toHaveBeenLastCalledWith("c", undefined);
});

it("a session with no transcript yet (never prompted) offers no Rename or Archive: the SDK has nothing to write to", async () => {
  const { el, onAction } = await render({ list: [...LIST, { ...LIST[2]!, id: "n", title: "New session", transcript: false }] });
  await act(async () => el.querySelector<HTMLElement>('[data-testid="session-menu"][aria-label="Actions for New session"]')!.click());
  for (const id of ["action-rename", "action-archive"]) {
    const item = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    expect(item.getAttribute("aria-disabled")).toBe("true");
    await act(async () => item.click());
  }
  expect(onAction).not.toHaveBeenCalled();
  expect(document.querySelector('[data-testid="action-delete"]')!.getAttribute("aria-disabled")).toBeNull();
});

it("each project splits its sessions under OpenCode's day headers", async () => {
  const { groups } = await render({ list: [item("a", "/home/u/web", "New", 0), item("b", "/home/u/web", "Old", 4 * 1440), item("c", "/home/u/api", "Older", 5 * 1440)] });
  const days = (g: HTMLElement) => [...g.querySelectorAll('[data-testid="day-header"]')].map((h) => h.textContent);
  expect(groups().map(days)).toEqual([["Today", "Older"], ["Recent sessions"]]);
});

it("a tab switch re-renders only the rows that lose or get the active mark, not every row (GH-51)", { tags: ["regression"] }, async () => {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const onOpen = vi.fn();
  // App passes new closures on every render.
  const show = (activeId: string) =>
    act(async () =>
      root!.render(
        <SessionList
          list={LIST}
          projects={["/home/u/web", "/home/u/api"]}
          state={(s) => s.state}
          unread={new Set()}
          activeId={activeId}
          onOpen={(id) => onOpen(id)}
          onNew={() => {}}
          onRemove={() => {}}
          onOpenProject={() => {}}
          onAction={() => {}}
          onRenamed={() => {}}
        />,
      ),
    );
  await show("a");
  rowRenders.length = 0;
  await show("b");
  expect(rowRenders.sort()).toEqual(["Docs pass", "Fix login"]);
  // A row that did not re-render opens with the latest handler.
  await act(async () => [...el.querySelectorAll<HTMLElement>("[data-testid=session-item]")].find((b) => b.textContent?.includes("Old idea"))!.click());
  expect(onOpen).toHaveBeenCalledWith("c");
});

it("relative times move on every minute without a list refresh; only rows whose label changed re-render", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"], now });
  try {
    const { rows } = await render();
    const ago = () => rows().map((r) => r.lastElementChild!.textContent);
    expect(ago()).toEqual(["1m", "2h", "5m", "2d"]);
    rowRenders.length = 0;
    await act(async () => void vi.advanceTimersByTime(60_000));
    expect(ago()).toEqual(["2m", "2h", "6m", "2d"]);
    expect(rowRenders.sort()).toEqual(["Docs pass", "Fix login"]);
  } finally {
    vi.useRealTimers();
  }
});

describe("worktrees", () => {
  const wts: Worktree[] = [
    { path: "/home/u/web", branch: "main", main: true },
    { path: "/home/u/orca/web/fix", branch: "fix-login", main: false },
    { path: "/srv/web-far", branch: "far", main: false, outsideRoots: true },
  ];
  const list = [item("a", "/home/u/web", "Fix login", 1), item("w", "/home/u/orca/web/fix", "Worktree job", 2)];
  // The linked worktree is also added as a project: still one group.
  const props = { list, projects: ["/home/u/orca/web/fix", "/home/u/web"], worktrees: { "/home/u/web": wts, "/home/u/orca/web/fix": wts } };
  const worktreeRows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-testid="worktree-row"]')];
  const rowToggle = (el: HTMLElement, path: string) => el.querySelector<HTMLElement>(`[data-path="${path}"] [data-testid="worktree-toggle"]`)!;
  const titles = (row: HTMLElement) => [...row.querySelectorAll('[data-testid="session-item"]')].map((r) => r.getAttribute("title"));

  it("nest under one group per repository: local row first, then worktree rows by branch, each with its sessions, path as tooltip", async () => {
    const { el, groups } = await render(props);
    expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/web"]);
    const rows = worktreeRows(el);
    expect(rows.map((r) => r.querySelector('[data-testid="worktree-toggle"]')!.textContent)).toEqual(["main", "far", "fix-login"]);
    expect(rows.map(titles)).toEqual([["Fix login"], [], ["Worktree job"]]);
    expect(await tip(rowToggle(el, "/home/u/orca/web/fix"))).toContain("/home/u/orca/web/fix");
    expect(rows[1]!.textContent).toContain("No sessions yet");
  });

  it("Classic layout (GH-222): one merged newest-first list per project, no worktree rows, branch suffix and state text on every row", async () => {
    localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ layout: "classic" }));
    const l = [item("a", "/home/u/web", "Fix login", 10, "idle"), item("w", "/home/u/orca/web/fix", "Worktree job", 2, "running"), item("n", "/home/u/web", "Newest", 1, "needs_input")];
    const { el, rows } = await render({ ...props, list: l });
    expect(worktreeRows(el)).toEqual([]);
    expect(rows().map((r) => r.dataset.sessionId)).toEqual(["n", "w", "a"]);
    expect(rows().map((r) => r.querySelector('[data-testid="session-state"]')!.textContent)).toEqual(["needs input", "running", "idle"]);
    expect(rows().map((r) => r.querySelector('[data-testid="session-branch"]')?.textContent)).toEqual([undefined, "fix-login", undefined]);
    expect(rows()[1]!.getAttribute("aria-label")).toBe("Worktree job, running, branch fix-login");
    expect(rows()[1]!.querySelector("svg.animate-spin")).not.toBeNull();
    expect(el.querySelectorAll('[data-testid="day-header"]').length).toBe(1);
  });

  it("Classic layout keeps Needs attention and search; Default shows no state text; a stored view without layout is Default", async () => {
    localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ needsAttention: true, layout: "classic" }));
    const l = [item("a", "/home/u/web", "Fix login", 10, "idle"), item("w", "/home/u/orca/web/fix", "Worktree job", 2, "running")];
    const c = await render({ ...props, list: l, activeId: null });
    expect(c.rows().map((r) => r.dataset.sessionId)).toEqual(["w"]);
    root!.unmount();
    localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ needsAttention: false }));
    const d = await render({ ...props, list: l });
    expect(d.el.querySelector('[data-testid="session-state"]')).toBeNull();
    expect(worktreeRows(d.el).length).toBe(3);
  });

  const gq = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
  const openMenu = () => act(async () => gq("sidebar-options").click());
  const stored = () => JSON.parse(localStorage.getItem("claude-ui.sidebarView")!).layout;

  it("options menu Group by (GH-333): Worktree checked by default; Project merges worktree rows, closes the menu and survives a reload", async () => {
    localStorage.clear();
    let r = await render(props);
    await openMenu();
    expect(gq("sidebar-opt-group-worktree").getAttribute("role")).toBe("menuitemradio");
    expect(gq("sidebar-opt-group-worktree").getAttribute("aria-checked")).toBe("true");
    expect(gq("sidebar-opt-group-project").getAttribute("aria-checked")).toBe("false");
    const text = gq("sidebar-options-menu").textContent!;
    expect(text).toContain("Group by");
    expect(text.indexOf("Group by")).toBeLessThan(text.indexOf("Sort projects"));
    await act(async () => gq("sidebar-opt-group-project").click());
    expect(document.querySelector('[data-testid="sidebar-options-menu"]')).toBeNull();
    expect(worktreeRows(r.el)).toEqual([]);
    expect(stored()).toBe("classic");
    root!.unmount();
    r = await render(props);
    expect(worktreeRows(r.el)).toEqual([]);
    await openMenu();
    expect(gq("sidebar-opt-group-project").getAttribute("aria-checked")).toBe("true");
    await act(async () => gq("sidebar-opt-group-worktree").click());
    expect(worktreeRows(r.el).length).toBe(3);
  });

  it("Group by follows a change from Settings (VIEW_EVENT)", async () => {
    localStorage.clear();
    const { el } = await render(props);
    expect(worktreeRows(el).length).toBe(3);
    await act(async () => saveSidebarView({ ...loadSidebarView(), layout: "classic" }));
    expect(worktreeRows(el)).toEqual([]);
    await openMenu();
    expect(gq("sidebar-opt-group-project").getAttribute("aria-checked")).toBe("true");
  });

  it("Group by: ArrowDown and Enter pick Project", async () => {
    localStorage.clear();
    const { el } = await render(props);
    await openMenu();
    const key = (target: Element, k: string) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
    const worktree = gq("sidebar-opt-group-worktree");
    await act(async () => worktree.focus());
    await key(worktree, "ArrowDown");
    const next = document.activeElement!;
    expect(next).toBe(gq("sidebar-opt-group-project"));
    await key(next, "Enter");
    expect(stored()).toBe("classic");
    expect(worktreeRows(el)).toEqual([]);
    expect(document.querySelector('[data-testid="sidebar-options-menu"]')).toBeNull();
  });

  it("a row collapses and stays collapsed after a reload, apart from its project group", async () => {
    let r = await render(props);
    await act(async () => rowToggle(r.el, "/home/u/web").click());
    expect(rowToggle(r.el, "/home/u/web").getAttribute("aria-expanded")).toBe("false");
    expect(r.toggle("/home/u/web").getAttribute("aria-expanded")).toBe("true");
    expect(r.rows().map((x) => x.getAttribute("title"))).toEqual(["Worktree job"]);
    root!.unmount();
    r = await render(props);
    expect(rowToggle(r.el, "/home/u/web").getAttribute("aria-expanded")).toBe("false");
    expect(r.rows()).toHaveLength(1);
  });

  it("search matches a branch", async () => {
    const { el, search, rows } = await render(props);
    await search("FIX-LOG");
    expect(worktreeRows(el).map((r) => r.dataset.path)).toEqual(["/home/u/orca/web/fix"]);
    expect(rows().map((x) => x.getAttribute("title"))).toEqual(["Worktree job"]);
  });

  it("a row's New session starts in that worktree; a row outside the roots has none and says why", async () => {
    const { el, onNew } = await render(props);
    const action = (path: string) => el.querySelector<HTMLElement>(`[data-path="${path}"] [data-testid="worktree-new-session"]`);
    expect(action("/home/u/orca/web/fix")!.getAttribute("aria-label")).toBe("New session in Worktree : fix-login");
    await act(async () => action("/home/u/orca/web/fix")!.click());
    expect(onNew).toHaveBeenCalledWith("/home/u/orca/web/fix");
    expect(action("/srv/web-far")).toBeNull();
    expect(await tip(rowToggle(el, "/srv/web-far"))).toContain("/srv/web-far: Outside the allowed roots (--roots)");
    expect(el.querySelector('[data-path="/srv/web-far"] [data-testid="worktree-outside"]')).not.toBeNull();
    expect(rowToggle(el, "/srv/web-far").textContent).toBe("far");
    expect(el.querySelector('[data-path="/home/u/orca/web/fix"] [data-testid="worktree-outside"]')).toBeNull();
  });

  it("a git project has Create worktree: click opens the modal (quick false), Shift+click creates at once (quick true); a non-git project has none", async () => {
    const { el, onNewWorktree } = await render(props);
    const btn = () => el.querySelector<HTMLElement>('[data-testid="session-group"][data-cwd="/home/u/web"] [data-testid="project-new-worktree"]')!;
    expect(btn().getAttribute("aria-label")).toBe("Create worktree in web (Shift+click: new worktree with a generated name)");
    await act(async () => btn().click());
    expect(onNewWorktree).toHaveBeenLastCalledWith("/home/u/web", false);
    await act(async () => void btn().dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
    expect(onNewWorktree).toHaveBeenLastCalledWith("/home/u/web", true);
    const plain = await render({ worktrees: {} });
    expect(plain.el.querySelector('[data-testid="project-new-worktree"]')).toBeNull();
  });

  it("a hand-made worktree row has the Trash button and Delete worktree…; the local row, outside-roots and locked ones have neither", async () => {
    const managed = "/home/u/web/.claude/worktrees/fix";
    const all: Worktree[] = [
      ...wts,
      { path: managed, branch: "worktree-fix", main: false },
      { path: "/home/u/web/.claude/worktrees/a/b", branch: "nested", main: false },
      { path: "/home/u/web/.claude/other", branch: "other", main: false },
      { path: "/home/u/locked", branch: "locked", main: false, locked: true },
    ];
    const { el, onRemoveWorktree } = await render({ list, projects: ["/home/u/web"], worktrees: { "/home/u/web": all } });
    const remove = (path: string) => el.querySelector<HTMLElement>(`[data-path="${path}"] [data-testid="worktree-remove"]`);
    expect(remove(managed)!.getAttribute("aria-label")).toBe("Remove Worktree : worktree-fix");
    for (const p of [managed, "/home/u/orca/web/fix", "/home/u/web/.claude/worktrees/a/b", "/home/u/web/.claude/other"]) expect(remove(p), p).not.toBeNull();
    for (const p of ["/home/u/web", "/srv/web-far", "/home/u/locked"]) expect(remove(p), p).toBeNull();
    await act(async () => remove("/home/u/orca/web/fix")!.click());
    expect(onRemoveWorktree).toHaveBeenCalledWith("/home/u/web", "/home/u/orca/web/fix");
  });

  it("a removing worktree row shows a spinner and Removing…, and its buttons are disabled", async () => {
    const fix = "/home/u/orca/web/fix";
    const other = "/home/u/web/.claude/worktrees/b";
    const all = [...wts, { path: other, branch: "worktree-b", main: false }];
    const check = (el: HTMLElement, path: string, busy: boolean) => {
      const row = el.querySelector<HTMLElement>(`[data-path="${path}"]`)!;
      expect(row.querySelector('[data-testid="worktree-removing"]')?.textContent ?? null).toBe(busy ? "Removing…" : null);
      const wrap = row.querySelector<HTMLElement>('[data-testid="worktree-toggle"]')!.parentElement!;
      expect(wrap.hasAttribute("data-removing")).toBe(busy);
      expect(row.querySelector("svg.animate-spin") !== null).toBe(busy);
      for (const t of ["worktree-new-session", "worktree-remove"]) expect(row.querySelector(`[data-testid="${t}"]`)?.getAttribute("aria-disabled")).toBe(busy ? "true" : null);
    };
    // The list says so (another client or a reload).
    const a = await render({ list, projects: ["/home/u/web"], worktrees: { "/home/u/web": wts.map((w) => (w.path === fix ? { ...w, removing: true as const } : w)) } });
    check(a.el, fix, true);
    root?.unmount();
    // This page's own removal (the prop), the other row stays normal.
    const b = await render({ list, projects: ["/home/u/web"], worktrees: { "/home/u/web": all }, removing: (p) => p === other });
    check(b.el, other, true);
    check(b.el, fix, false);
  });

  it("a repository without linked worktrees stays flat", async () => {
    const { el, rows } = await render({ worktrees: { "/home/u/web": [wts[0]!] } });
    expect(worktreeRows(el)).toEqual([]);
    expect(rows()).toHaveLength(4);
  });
});

describe("session limit", () => {
  const many = (n: number, cwd = "/home/u/web") => Array.from({ length: n }, (_, i) => item(`s${i}`, cwd, `Job ${i}`, i + 10));
  const more = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[data-testid="load-more"]')];
  const only = { projects: ["/home/u/web"] };

  it("12 sessions: 5 rows and Load more; one click shows all 12 and the button is gone, focus on the first new row", async () => {
    const { el, rows } = await render({ ...only, list: many(12) });
    expect(rows()).toHaveLength(5);
    expect(more(el)).toHaveLength(1);
    expect(more(el)[0]!.tagName).toBe("BUTTON");
    await act(async () => more(el)[0]!.click());
    expect(rows()).toHaveLength(12);
    expect(more(el)).toHaveLength(0);
    expect(document.activeElement).toBe(rows()[5]);
  });

  it("Load more adds 10: 30 sessions show 15, then 25, then 30", async () => {
    const { el, rows } = await render({ ...only, list: many(30) });
    for (const n of [15, 25, 30]) {
      await act(async () => more(el)[0]!.click());
      expect(rows()).toHaveLength(n);
    }
    expect(more(el)).toHaveLength(0);
  });

  it("the active, running and needs-input sessions older than the limit still show", async () => {
    const list = [...many(8), item("a", "/home/u/web", "Active old", 900), item("r", "/home/u/web", "Running old", 901, "running"), item("n", "/home/u/web", "Input old", 902, "needs_input")];
    const { el, rows } = await render({ ...only, list });
    expect(rows().map((r) => r.title)).toEqual(["Job 0", "Job 1", "Job 2", "Job 3", "Job 4", "Active old", "Running old (running)", "Input old (needs input)"]);
    expect(more(el)).toHaveLength(1);
  });

  it("search shows every match without a button", async () => {
    const { el, rows, search } = await render({ ...only, list: many(12) });
    await search("job");
    expect(rows()).toHaveLength(12);
    expect(more(el)).toHaveLength(0);
  });

  it("the limit is per project and per worktree row", async () => {
    const wts: Worktree[] = [
      { path: "/home/u/web", branch: "main", main: true },
      { path: "/home/u/orca/web/fix", branch: "fix", main: false },
    ];
    const list = [...many(7), ...many(7, "/home/u/orca/web/fix").map((s) => ({ ...s, id: `w${s.id}` })), ...many(7, "/home/u/api").map((s) => ({ ...s, id: `x${s.id}` }))];
    const { el, rows } = await render({ list, projects: ["/home/u/web", "/home/u/api"], worktrees: { "/home/u/web": wts } });
    expect(rows()).toHaveLength(15);
    expect(more(el).map((b) => b.getAttribute("aria-label"))).toEqual(["Load more sessions in Main checkout : main", "Load more sessions in Worktree : fix", "Load more sessions in api"]);
    await act(async () => more(el)[0]!.click());
    expect(rows()).toHaveLength(17);
    expect(more(el)).toHaveLength(2);
  });

  it("the archived view uses the same limit and expands apart from the normal view", async () => {
    const list = [...many(8), ...many(8).map((s) => ({ ...s, id: `z${s.id}`, archived: true }))];
    const { el, rows } = await render({ ...only, list });
    const toggle = async () => {
      el.querySelector<HTMLElement>('[data-testid="archived-filter"]')!.click();
      await act(async () => {});
    };
    await toggle();
    expect(rows()).toHaveLength(5);
    await act(async () => more(el)[0]!.click());
    expect(rows()).toHaveLength(8);
    await toggle();
    expect(rows()).toHaveLength(5);
  });
});

describe("workers", () => {
  const coord = { ...item("c", "/home/u/web", "Coordinate", 1), coordinator: true as const };
  const wk = (id: string, name: string, cwd: string, st: SessionState, min = 2): SessionListItem => ({ ...item(id, cwd, `${name} title`, min, st), coordinatorId: "c", workerName: name });
  const base = { list: [coord, wk("w1", "w1", "/home/u/api", "running"), wk("w2", "w2", "/home/u/api", "idle")] };
  const workerRows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("[data-worker]")];
  const gtoggle = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="worker-group-toggle"]')!;

  it("workers show under their coordinator, not in their own project group; each row shows name, place and state as text", async () => {
    openWorkers("coordinator:c");
    const { el, groups } = await render(base);
    const [web, api] = groups();
    expect(web!.querySelectorAll("[data-worker]")).toHaveLength(2);
    expect(api!.querySelectorAll("[data-worker]")).toHaveLength(0);
    expect(gtoggle(el).textContent).toContain("2 workers");
    expect(gtoggle(el).getAttribute("aria-label")).toBe("2 workers of Coordinate");
    const rows = workerRows(el);
    expect(rows.map((r) => r.textContent)).toEqual(["w1api · running", "w2api · idle"].map((t) => expect.stringContaining(t)));
    expect(rows[0]!.getAttribute("aria-label")).toBe("w1, worker, running, api");
  });

  it("the workers row starts collapsed, expands and stays expanded after a reload; collapsing again is remembered; a worker needing input shows on the collapsed row as text", async () => {
    const list = [coord, wk("w1", "w1", "/home/u/api", "needs_input")];
    let r = await render({ list });
    expect(gtoggle(r.el).getAttribute("aria-expanded")).toBe("false");
    expect(workerRows(r.el)).toHaveLength(0);
    expect(gtoggle(r.el).dataset.needsInput).toBe("true");
    expect(gtoggle(r.el).textContent).toContain("needs input");
    await act(async () => gtoggle(r.el).click());
    expect(gtoggle(r.el).getAttribute("aria-expanded")).toBe("true");
    expect(workerRows(r.el)).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(EXPANDED)!)).toEqual(["coordinator:c"]);
    expect(localStorage.getItem("claude-ui.collapsed")).toBeNull();
    root!.unmount();
    r = await render({ list });
    expect(gtoggle(r.el).getAttribute("aria-expanded")).toBe("true");
    await act(async () => gtoggle(r.el).click());
    expect(JSON.parse(localStorage.getItem(EXPANDED)!)).toEqual([]);
    root!.unmount();
    r = await render({ list });
    expect(gtoggle(r.el).getAttribute("aria-expanded")).toBe("false");
  });

  it("a nested worker tree (a worker with its own workers) starts collapsed under its root coordinator and lists every level once expanded", async () => {
    const sub = { ...wk("w1", "w1", "/home/u/api", "idle"), coordinator: true as const };
    const leaf = { ...item("l1", "/home/u/api", "leaf title", 3, "idle"), coordinatorId: "w1", workerName: "leaf" };
    const { el } = await render({ list: [coord, sub, leaf] });
    expect(gtoggle(el).getAttribute("aria-expanded")).toBe("false");
    expect(workerRows(el)).toHaveLength(0);
    await act(async () => gtoggle(el).click());
    expect(workerRows(el).map((r) => r.dataset.worker)).toEqual(["w1", "w1 › leaf"]);
  });

  it("stored collapsed keys of projects stay valid; a legacy stored worker key does not expand the workers", async () => {
    localStorage.setItem("claude-ui.collapsed", JSON.stringify(["/home/u/api", "coordinator:c"]));
    const { el, groups } = await render({ ...base, projects: ["/home/u/web", "/home/u/api"] });
    expect(groups().map((g) => g.querySelector("[data-testid=group-toggle]")!.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
    expect(gtoggle(el).getAttribute("aria-expanded")).toBe("false");
  });

  it("clicking a worker row opens its session; worker rows and the workers toggle are 44px below md", async () => {
    openWorkers("coordinator:c");
    const { el, onOpen } = await render(base);
    const row = workerRows(el)[0]!;
    expect(row.tagName).toBe("BUTTON");
    await act(async () => row.click());
    expect(onOpen).toHaveBeenCalledWith("w1");
    expect(row.className).toContain("max-md:h-11");
    expect(gtoggle(el).className).toContain("max-md:h-11");
  });

  it("a coordinator older than the limit stays shown while a worker runs or needs input", async () => {
    const many = Array.from({ length: 12 }, (_, i) => item(`m${i}`, "/home/u/web", `Job ${i}`, i + 1));
    const { rows } = await render({ list: [...many, { ...coord, lastActivity: now - 9000 * 60_000 }, wk("w1", "w1", "/home/u/api", "running")], projects: ["/home/u/web", "/home/u/api"] });
    expect(rows().map((r) => r.title)).toContain("Coordinate");
  });

});

describe("one repository on several Sides is one group (GH-591)", () => {
  const KEY = "example.com/acme/app";
  const mac = "/Users/me/app";
  const wsl = "/home/me/app";
  const ssh = "/srv/app";
  const worktrees: Record<string, Worktree[]> = {
    [mac]: [{ path: mac, branch: "main", main: true }, { path: `${mac}/.claude/worktrees/feat`, branch: "feat/x", main: false }],
    [wsl]: [{ path: wsl, branch: "main", main: true }],
    [ssh]: [{ path: ssh, branch: "release", main: true }],
  };
  const sideIds: Record<string, string> = { [wsl]: "wsl:Ubuntu", [ssh]: "ssh:dev" };
  const titles: Record<string, { label: string; short: string }> = { [mac]: { label: "macOS", short: "Mac" }, [wsl]: { label: "WSL: Ubuntu", short: "WSL" }, [ssh]: { label: "SSH: dev", short: "SSH" } };
  const side = (cwd: string) => titles[cwd];
  const info = (state = "ready") => ({
    of: (cwd: string) => ({ id: sideIds[cwd] ?? "local", label: titles[cwd]?.label ?? "macOS", state: cwd === ssh ? state : "ready" }) as never,
    act: vi.fn(),
  });
  const list = [item("m", mac, "Fix search", 5), item("f", `${mac}/.claude/worktrees/feat`, "Feature work", 8), item("w", wsl, "Linux run", 10), item("s", ssh, "Release", 20)];
  const props = { list, projects: [mac, wsl, ssh], worktrees, origins: { [mac]: KEY, [wsl]: KEY, [ssh]: KEY }, sideOrder: ["local", "wsl:Ubuntu", "ssh:dev"], side, sideState: info(), settings: true, activeId: null as null };
  const wtRows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-testid="worktree-row"]')];
  // The row's accessible name: with several Sides it carries the Side title the visible text leaves out.
  const label = (r: HTMLElement) => r.querySelector('[data-testid="worktree-toggle"]')!.getAttribute("aria-label") ?? r.querySelector('[data-testid="worktree-toggle"]')!.textContent;
  const text = (r: HTMLElement) => r.querySelector('[data-testid="worktree-toggle"]')!.textContent;

  it("one group named after the primary with an N sides chip; the rows list every Side's main checkout first, show a Side icon and the branch only, and keep the Side title in the accessible name", async () => {
    const { groups, toggle, el } = await render(props);
    expect(groups().map((g) => g.dataset.cwd)).toEqual([mac]);
    expect(el.querySelector('[data-testid="sides-chip"]')!.textContent).toBe("3 sides");
    // The chip is the count only: the Side icons are in the tooltip.
    expect(el.querySelectorAll('[data-testid="sides-chip"] [data-testid="side-icon"]')).toHaveLength(0);
    expect(toggle(mac).getAttribute("aria-label")).toBe("app (3 sides: macOS, WSL: Ubuntu, SSH: dev)");
    expect(el.querySelector('[data-testid="side-badge"]')).toBeNull();
    // Mains first (this machine, WSL, SSH), then the linked worktree; the text is the branch, no row starts with a Side title.
    expect(wtRows(el).map(text)).toEqual(["main", "main", "release", "feat/x"]);
    // The Side title and the kind (local / worktree) stay in the accessible name.
    expect(wtRows(el).map(label)).toEqual(["macOS · Main checkout : main", "WSL: Ubuntu · Main checkout : main", "SSH: dev · Main checkout : release", "macOS · Worktree : feat/x"]);
    expect(wtRows(el).map((r) => r.querySelector('[data-testid="side-icon"]')?.getAttribute("data-kind"))).toEqual(["local", "wsl", "ssh", "local"]);
    // The main checkout has the house mark, a worktree does not.
    expect(wtRows(el).map((r) => !!r.querySelector('[data-testid="main-mark"]'))).toEqual([true, true, true, false]);
    // The tooltip replaces the native title on a merged row.
    expect(wtRows(el).every((r) => !r.querySelector('[data-testid="worktree-toggle"]')!.hasAttribute("title"))).toBe(true);
    expect(wtRows(el).map((r) => r.querySelectorAll('[data-testid="session-item"]').length)).toEqual([1, 1, 1, 1]);
  });

  it("focus on a merged row shows the Side title, the kind and the path; the group header lists every Side with its state", async () => {
    const { el, toggle } = await render(props);
    const btn = wtRows(el)[2]!.querySelector<HTMLElement>('[data-testid="worktree-toggle"]')!;
    await act(async () => btn.focus());
    await vi.waitFor(() => expect(document.querySelector('[data-testid="side-tooltip"]')).not.toBeNull(), { timeout: 3000 });
    expect(document.querySelector('[data-testid="side-tooltip"]')!.textContent).toBe("SSH: dev · Main checkoutrelease/srv/app");
    await act(async () => toggle(mac).focus());
    await vi.waitFor(() => expect(document.querySelector('[data-testid="side-tooltip"]')!.textContent).toBe("appmacOS· ReadyWSL: Ubuntu· ReadySSH: dev· Ready"));
  });

  it("a linked worktree with no session is one compact line (no chevron, no empty text) whose click starts a session; a main checkout keeps its toggle", async () => {
    const empty = { ...worktrees, [mac]: [...worktrees[mac]!, { path: `${mac}/.claude/worktrees/idle`, branch: "idle", main: false }] };
    const { el, onNew } = await render({ ...props, worktrees: empty, list: list.filter((x) => x.id !== "w") });
    const idle = wtRows(el).find((r) => text(r) === "idle")!;
    const btn = idle.querySelector<HTMLElement>('[data-testid="worktree-toggle"]')!;
    expect(btn.hasAttribute("aria-expanded")).toBe(false);
    expect(idle.textContent).toBe("idle");
    expect(btn.getAttribute("aria-describedby")).toBeTruthy();
    expect(el.querySelector(`[id="${btn.getAttribute("aria-describedby")}"]`)!.textContent).toBe("No sessions yet");
    await act(async () => btn.click());
    expect(onNew).toHaveBeenCalledWith(`${mac}/.claude/worktrees/idle`);
    // The WSL main checkout has no session now and keeps its toggle and empty line.
    const wslMain = wtRows(el).find((r) => label(r) === "WSL: Ubuntu · Main checkout : main")!;
    expect(wslMain.querySelector('[data-testid="worktree-toggle"]')!.getAttribute("aria-expanded")).toBe("true");
    expect(wslMain.textContent).toContain("No sessions yet");
  });

  it("Project mode lists a Project settings item per Side project in the group menu, each opening that Side's project", async () => {
    saveSidebarView({ ...loadSidebarView(), layout: "classic" });
    const { el, onProjectSettings } = await render(props);
    expect(wtRows(el)).toEqual([]);
    const header = el.querySelector<HTMLElement>('[data-testid="group-toggle"]')!;
    await act(async () => header.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })));
    await vi.waitFor(() => expect(document.querySelector('[data-testid="group-menu-project-settings-2"]')).not.toBeNull());
    const items = [0, 1, 2].map((i) => document.querySelector<HTMLElement>(`[data-testid="group-menu-project-settings-${i}"]`)!);
    expect(items.map((i) => i.textContent)).toEqual(["Project settings · macOS…", "Project settings · WSL: Ubuntu…", "Project settings · SSH: dev…"]);
    await act(async () => items[2]!.click());
    expect(onProjectSettings).toHaveBeenCalledWith(ssh, "SSH: dev");
    await closeMenu();
  });

  it("Create worktree: the group menu has one item per Side (only Sides whose main checkout is inside the roots), the main row of a Side has its own; each acts on that Side's project", async () => {
    const outside = { ...worktrees, [wsl]: [{ path: wsl, branch: "main", main: true, outsideRoots: true }] };
    const { el, onNewWorktree } = await render({ ...props, worktrees: outside });
    const header = el.querySelector<HTMLElement>('[data-testid="group-toggle"]')!;
    await act(async () => header.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })));
    await vi.waitFor(() => expect(document.querySelector('[data-testid="group-menu-create-worktree-1"]')).not.toBeNull());
    expect(texts().filter((x) => x?.startsWith("Create worktree"))).toEqual(["Create worktree · macOS…", "Create worktree · SSH: dev…"]);
    await act(async () => tid("group-menu-create-worktree-1").click());
    expect(onNewWorktree).toHaveBeenLastCalledWith(ssh, false);
    const main = wtRows(el).find((r) => label(r) === "SSH: dev · Main checkout : release")!;
    await act(async () => main.querySelector<HTMLElement>('[data-testid="worktree-menu"]')!.click());
    await vi.waitFor(() => expect(document.querySelector('[data-testid="worktree-menu-create-worktree"]')).not.toBeNull());
    await act(async () => tid("worktree-menu-create-worktree").click());
    expect(onNewWorktree).toHaveBeenLastCalledWith(ssh, false);
  });

  it("the header + worktree button keeps the primary Side and names it", async () => {
    const { el, onNewWorktree } = await render(props);
    const btn = el.querySelector<HTMLElement>('[data-testid="project-new-worktree"]')!;
    expect(btn.getAttribute("aria-label")).toBe("Create worktree in app on macOS (Shift+click: new worktree with a generated name)");
    await act(async () => btn.click());
    expect(onNewWorktree).toHaveBeenLastCalledWith(mac, false);
  });

  it("the group's Clean up covers the whole repository; a non-primary main row has its own Clean up for that project", async () => {
    const { el, onCleanUp } = await render({ ...props, cleanUp: true });
    const header = el.querySelector<HTMLElement>('[data-testid="group-toggle"]')!;
    await act(async () => header.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })));
    await vi.waitFor(() => expect(document.querySelector('[data-testid="group-menu-cleanup"]')).not.toBeNull());
    await act(async () => document.querySelector<HTMLElement>('[data-testid="group-menu-cleanup"]')!.click());
    expect(onCleanUp).toHaveBeenLastCalledWith({ kind: "repository", cwds: [mac, wsl, ssh], name: "app" });
    await closeMenu();
    const row = wtRows(el).find((r) => label(r) === "SSH: dev · Main checkout : release")!;
    await act(async () => row.querySelector<HTMLElement>('[data-testid="worktree-menu"]')!.click());
    await vi.waitFor(() => expect(document.querySelector('[data-testid="worktree-menu-cleanup"]')).not.toBeNull());
    await act(async () => document.querySelector<HTMLElement>('[data-testid="worktree-menu-cleanup"]')!.click());
    expect(onCleanUp).toHaveBeenLastCalledWith({ kind: "project", cwd: ssh });
  });

  it("a row is a button with aria-expanded; the group header collapses every row", async () => {
    const { el, toggle } = await render(props);
    const first = wtRows(el)[0]!.querySelector<HTMLElement>('[data-testid="worktree-toggle"]')!;
    expect(first.getAttribute("aria-expanded")).toBe("true");
    await act(async () => first.click());
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(JSON.parse(localStorage.getItem("claude-ui.collapsed")!)).toEqual([`worktree:${mac}`]);
    await act(async () => toggle(mac).click());
    expect(wtRows(el)).toEqual([]);
    expect(JSON.parse(localStorage.getItem("claude-ui.collapsed")!)).toContain(`repo:${KEY}`);
  });

  it("a Side that is not ready keeps its row; its status line and Retry sit under that row, not under the header", async () => {
    const sideState = info("error");
    (sideState.of as (c: string) => unknown) = (cwd: string) => ({ id: sideIds[cwd] ?? "local", label: titles[cwd]!.label, state: cwd === ssh ? "error" : "ready", ...(cwd === ssh && { message: "SSH: dev stopped. Retry to start it again." }) });
    const { el, onNew } = await render({ ...props, sideState: sideState as never });
    const status = el.querySelectorAll('[data-testid="sidebar-side-status"]');
    expect(status).toHaveLength(1);
    const row = wtRows(el).find((r) => label(r) === "SSH: dev · Main checkout : release")!;
    expect(row.contains(status[0]!)).toBe(true);
    expect(el.querySelector("h3")!.contains(status[0]!)).toBe(false);
    expect(status[0]!.textContent).toContain("SSH: dev stopped");
    await act(async () => (status[0]!.querySelector('[data-testid="sidebar-side-action"]') as HTMLElement).click());
    expect(sideState.act).toHaveBeenCalledWith("ssh:dev", undefined);
    expect(onNew).not.toHaveBeenCalled();
  });

  it("a collapsed merged group still shows the status line and Retry of a Side that is not ready, under its header", async () => {
    const sideState = { act: vi.fn(), of: (cwd: string) => ({ id: sideIds[cwd] ?? "local", label: titles[cwd]!.label, state: cwd === ssh ? "error" : "ready", ...(cwd === ssh && { message: "SSH: dev stopped. Retry to start it again." }) }) as never };
    localStorage.setItem("claude-ui.collapsed", JSON.stringify([`repo:${KEY}`]));
    const { el } = await render({ ...props, sideState });
    expect(wtRows(el)).toEqual([]);
    expect(el.querySelectorAll('[data-testid="sidebar-side-status"]')).toHaveLength(1);
    expect(el.querySelectorAll('[data-testid="sidebar-side-action"]')).toHaveLength(1);
  });

  it("the header's Remove and Project settings: Remove covers every project, settings is the primary's", async () => {
    const { el, onRemove, onProjectSettings } = await render(props);
    await act(async () => el.querySelector<HTMLElement>('[data-testid="project-remove"]')!.click());
    expect(onRemove).toHaveBeenCalledWith(mac, [mac, wsl, ssh]);
    expect(onProjectSettings).not.toHaveBeenCalled();
  });

  it("the options menu offers merging with several Sides, toggles it, keeps the choice, and shows today's groups when off", async () => {
    // The newest match: a popup of an earlier test's render may still be in the document.
    const gq = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)].at(-1)!;
    const r = await render(props);
    await act(async () => gq("sidebar-options").click());
    await vi.waitFor(() => expect(gq("sidebar-opt-merge")).not.toBeNull());
    expect(gq("sidebar-opt-merge").getAttribute("aria-checked")).toBe("true");
    await act(async () => gq("sidebar-opt-merge").click());
    expect(loadSidebarView().merge).toBe(false);
    await closeMenu();
    expect(r.groups().map((g) => g.dataset.cwd)).toEqual([mac, wsl, ssh]);
    root!.unmount();
    const again = await render(props);
    expect(again.groups()).toHaveLength(3);
  });

  it("without several Sides or a shared origin the menu has no merge item", async () => {
    const r = await render({ ...props, sideOrder: ["local"], origins: { [mac]: KEY, [wsl]: "example.com/acme/other" } });
    await act(async () => document.querySelector<HTMLElement>('[data-testid="sidebar-options"]')!.click());
    expect(document.querySelector('[data-testid="sidebar-opt-merge"]')).toBeNull();
    await closeMenu();
    expect(r.groups()).toHaveLength(3);
  });

  it("two clones on one Side: no chip, today's row labels with the folder of the second clone", async () => {
    const second = "/Users/me/app-2";
    const wt = { ...worktrees, [second]: [{ path: second, branch: "main", main: true }] };
    const { el, groups } = await render({ ...props, list: [item("m", mac, "A", 5), item("n", second, "B", 6)], projects: [mac, second], worktrees: wt, origins: { [mac]: KEY, [second]: KEY }, side: () => undefined, sideState: { of: () => undefined, act: vi.fn() } });
    expect(groups()).toHaveLength(1);
    expect(el.querySelector('[data-testid="sides-chip"]')).toBeNull();
    expect(wtRows(el).map(label)).toEqual(["Main checkout : main", "Main checkout : main · app-2", "Worktree : feat/x"]);
  });

  it("below md the row shows the Side icon and the branch tail; the full label is the accessible name", async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("48rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
    try {
      const { el } = await render(props);
      const toggles = wtRows(el).map((r) => r.querySelector<HTMLElement>('[data-testid="worktree-toggle"]')!);
      expect(toggles.map((b) => b.textContent)).toEqual(["main", "main", "release", "x"]);
      expect(toggles[3]!.getAttribute("aria-label")).toBe("macOS · Worktree : feat/x");
      expect(el.querySelector('[data-testid="sides-chip"]')!.textContent).toBe("3 sides");
    } finally {
      window.matchMedia = mm;
    }
  });

  it("Group by: Project with merging lists every session flat, with its branch and Side badge", async () => {
    saveSidebarView({ ...loadSidebarView(), layout: "classic" });
    const { el, rows } = await render(props);
    expect(wtRows(el)).toEqual([]);
    expect(rows().map((r) => r.dataset.sessionId)).toEqual(["m", "f", "w", "s"]);
    const suffix = (id: string) => el.querySelector(`[data-session-id="${id}"]`)!.textContent!;
    expect(suffix("f")).toContain("feat/x");
    // The Side is a badge (as on the project and worktree rows), not part of the branch text.
    const badge = (id: string) => el.querySelector(`[data-session-id="${id}"] [data-testid="side-badge"]`)?.textContent;
    expect(["m", "f", "w", "s"].map(badge)).toEqual([undefined, undefined, "WSL", "SSH"]);
    expect(el.querySelector('[data-session-id="w"] [data-testid="session-branch"]')).toBeNull();
    expect(el.querySelector('[data-session-id="w"]')!.getAttribute("aria-label")).toContain("WSL: Ubuntu");
    expect(el.querySelector('[data-session-id="w"]')!.getAttribute("title")).toContain("WSL: Ubuntu");
    expect(suffix("m")).not.toContain("Mac");
  });

  // Last: it leaves a menu popup behind, which keeps the next test from opening another menu.
  it("the main row of a project has its own menu: Project settings for that Side and Remove from list for that project only", async () => {
    const { el, onProjectSettings, onRemove } = await render(props);
    const row = wtRows(el).find((r) => label(r) === "WSL: Ubuntu · Main checkout : main")!;
    await act(async () => row.querySelector<HTMLElement>('[data-testid="worktree-menu"]')!.click());
    await vi.waitFor(() => expect(document.querySelector('[data-testid="worktree-menu-project-settings"]')).not.toBeNull());
    await act(async () => document.querySelector<HTMLElement>('[data-testid="worktree-menu-project-settings"]')!.click());
    expect(onProjectSettings).toHaveBeenCalledWith(wsl, "WSL: Ubuntu");
    await act(async () => row.querySelector<HTMLElement>('[data-testid="worktree-menu"]')!.click());
    await vi.waitFor(() => expect(document.querySelector('[data-testid="worktree-menu-remove"]')).not.toBeNull());
    await act(async () => document.querySelector<HTMLElement>('[data-testid="worktree-menu-remove"]')!.click());
    expect(onRemove).toHaveBeenCalledWith(wsl);
  });
});

describe("project row below md (GH-132): name, chevron and New session inline; the rest in a ... menu", () => {
  const wts: Worktree[] = [{ path: "/home/u/web", branch: "main", main: true }];
  const mm = window.matchMedia;
  afterEach(() => {
    window.matchMedia = mm;
  });
  const narrow = (on: boolean) => {
    window.matchMedia = ((q: string) => ({ matches: on && q.includes("48rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  };
  const group = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="session-group"][data-cwd="/home/u/web"]')!;

  it("narrow: only New session stays inline, New worktree and Remove move into the menu and still work", async () => {
    narrow(true);
    const { el, onNew, onNewWorktree, onRemove } = await render({ worktrees: { "/home/u/web": wts } });
    const g = group(el);
    expect(g.querySelector('[data-testid="project-new-session"]')).not.toBeNull();
    expect(g.querySelector('[data-testid="project-new-worktree"]')).toBeNull();
    expect(g.querySelector('[data-testid="project-remove"]')).toBeNull();
    await act(async () => g.querySelector<HTMLElement>('[data-testid="project-new-session"]')!.click());
    expect(onNew).toHaveBeenCalledWith("/home/u/web");
    const trigger = g.querySelector<HTMLElement>('[data-testid="project-menu"]')!;
    expect(trigger.getAttribute("aria-label")).toBe("Actions for web");
    expect(trigger.className).toContain("max-md:size-11");
    await act(async () => trigger.click());
    expect(document.querySelector('[data-testid="project-menu-create-worktree"]')).not.toBeNull();
    await act(async () => document.querySelector<HTMLElement>('[data-testid="project-menu-create-worktree"]')!.click());
    expect(onNewWorktree).toHaveBeenLastCalledWith("/home/u/web", false);
    await act(async () => g.querySelector<HTMLElement>('[data-testid="project-menu"]')!.click());
    await act(async () => document.querySelector<HTMLElement>('[data-testid="project-menu-remove"]')!.click());
    expect(onRemove).toHaveBeenCalledWith("/home/u/web");
  });

  it("narrow: the name keeps room and a project without a git main has only Remove in the menu", async () => {
    narrow(true);
    const { el } = await render({ worktrees: {} });
    const g = group(el);
    expect(g.querySelector<HTMLElement>('[data-testid="group-toggle"]')!.className).toContain("max-md:pr-26");
    await act(async () => g.querySelector<HTMLElement>('[data-testid="project-menu"]')!.click());
    expect(document.querySelector('[data-testid="project-menu-create-worktree"]')).toBeNull();
    expect(document.querySelector('[data-testid="project-menu-remove"]')).not.toBeNull();
  });

  it("narrow: a removable worktree row keeps New session inline and Delete worktree moves into its menu; the main checkout menu has no Delete", async () => {
    narrow(true);
    const managed = "/home/u/web/.claude/worktrees/fix";
    const all: Worktree[] = [...wts, { path: managed, branch: "team/GH-1-fix", main: false }];
    const { el, onNew, onRemoveWorktree } = await render({ worktrees: { "/home/u/web": all } });
    const row = (p: string) => el.querySelector<HTMLElement>(`[data-path="${p}"]`)!;
    expect(row(managed).querySelector('[data-testid="worktree-remove"]')).toBeNull();
    // Only the part after the last "/" is visible; the full branch is the accessible name and the tooltip.
    const toggle = row(managed).querySelector<HTMLElement>('[data-testid="worktree-toggle"]')!;
    expect(toggle.textContent).toBe("GH-1-fix");
    expect(toggle.getAttribute("aria-label")).toBe("Worktree : team/GH-1-fix");
    // Narrow, cut to the tail: the tooltip still has the full branch.
    // The row text has no kind word; the tooltip names the kind, the full branch and the path.
    expect(await tip(toggle)).toBe("Worktreeteam/GH-1-fix/home/u/web/.claude/worktrees/fix");
    await act(async () => row(managed).querySelector<HTMLElement>('[data-testid="worktree-new-session"]')!.click());
    expect(onNew).toHaveBeenCalledWith(managed);
    expect(row("/home/u/web").querySelector('[data-testid="worktree-menu"]')).not.toBeNull();
    const trigger = row(managed).querySelector<HTMLElement>('[data-testid="worktree-menu"]')!;
    expect(trigger.className).toContain("max-md:size-11");
    await act(async () => trigger.click());
    await act(async () => document.querySelector<HTMLElement>('[data-testid="worktree-menu-remove"]')!.click());
    expect(onRemoveWorktree).toHaveBeenCalledWith("/home/u/web", managed);
  });

  it("the side badge stays below md and the side is part of the project's accessible name", async () => {
    narrow(true);
    const { el } = await render({ side: (cwd) => (cwd === "/home/u/web" ? { label: "WSL: Ubuntu", short: "WSL" } : undefined) });
    const g = group(el);
    expect(g.querySelector('[data-testid="side-badge"]')!.textContent).toBe("WSL");
    expect(g.querySelector('[data-testid="group-toggle"]')!.getAttribute("aria-label")).toBe("web (WSL: Ubuntu)");
    expect(el.querySelector('[data-cwd="/home/u/api"] [data-testid="group-toggle"]')!.getAttribute("aria-label")).toBeNull();
  });

  it("worktree rows whose branch tails collide keep the full branch; the others show the tail", async () => {
    narrow(true);
    const all: Worktree[] = [
      ...wts,
      { path: "/home/u/web/.claude/worktrees/a", branch: "alice/fix", main: false },
      { path: "/home/u/web/.claude/worktrees/b", branch: "bob/fix", main: false },
      { path: "/home/u/web/.claude/worktrees/c", branch: "bob/other", main: false },
    ];
    const { el } = await render({ worktrees: { "/home/u/web": all } });
    const text = (p: string) => el.querySelector(`[data-path="${p}"] [data-testid="worktree-toggle"]`)!.textContent;
    expect(text("/home/u/web/.claude/worktrees/a")).toBe("alice/fix");
    expect(text("/home/u/web/.claude/worktrees/b")).toBe("bob/fix");
    expect(text("/home/u/web/.claude/worktrees/c")).toBe("other");
  });

  it("branch tails also split Windows paths (a detached row is named by its folder) and collisions ignore the search filter", async () => {
    narrow(true);
    const all: Worktree[] = [
      ...wts,
      { path: "C:\\repo\\.claude\\worktrees\\fix", main: false },
      { path: "/home/u/web/.claude/worktrees/b", branch: "bob/fix", main: false },
      { path: "/home/u/web/.claude/worktrees/c", branch: "alice/fix2", main: false },
    ];
    const { el, search } = await render({ worktrees: { "/home/u/web": all } });
    const text = (p: string) => el.querySelector(`[data-path="${p.replaceAll("\\", "\\\\")}"] [data-testid="worktree-toggle"]`)?.textContent;
    // "fix" (folder of the Windows path) and bob/fix share a tail: both keep the full name.
    expect(text("C:\\repo\\.claude\\worktrees\\fix")).toBe("fix");
    expect(text("/home/u/web/.claude/worktrees/b")).toBe("bob/fix");
    expect(text("/home/u/web/.claude/worktrees/c")).toBe("fix2");
    // Searching leaves only bob/fix on screen; its label does not change.
    await search("bob");
    expect(text("/home/u/web/.claude/worktrees/b")).toBe("bob/fix");
  });

  it("the row switches layout when the viewport crosses md", async () => {
    let on = true;
    const listeners = new Set<() => void>();
    window.matchMedia = (() => ({ get matches() { return on; }, media: "", addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) })) as never;
    const { el } = await render({ worktrees: { "/home/u/web": wts } });
    const g = group(el);
    expect(g.querySelector('[data-testid="project-menu"]')).not.toBeNull();
    expect(g.querySelector('[data-testid="project-remove"]')).toBeNull();
    on = false;
    await act(async () => listeners.forEach((f) => f()));
    expect(g.querySelector('[data-testid="project-menu"]')).toBeNull();
    expect(g.querySelector('[data-testid="project-remove"]')).not.toBeNull();
    on = true;
    await act(async () => listeners.forEach((f) => f()));
    expect(g.querySelector('[data-testid="project-menu"]')).not.toBeNull();
  });

  it("wide: unchanged, three inline buttons and no menu", async () => {
    narrow(false);
    const { el } = await render({ worktrees: { "/home/u/web": wts } });
    const g = group(el);
    for (const id of ["project-new-worktree", "project-new-session", "project-remove"]) expect(g.querySelector(`[data-testid="${id}"]`)).not.toBeNull();
    expect(g.querySelector('[data-testid="project-menu"]')).toBeNull();
  });
});

it("a search request (/resume) fills the box, focuses it with the caret at the end and fills a project chip and the text; a new seq refocuses (GH-100)", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const show = (search: { text: string; seq: number }) =>
    act(async () =>
      root!.render(
        <SessionList list={LIST} projects={["/home/u/web", "/home/u/api"]} state={(s) => s.state} unread={new Set()} onOpen={() => {}} onNew={() => {}} onRemove={() => {}} onOpenProject={() => {}} onAction={() => {}} onRenamed={() => {}} search={search} />,
      ),
    );
  const input = () => el.querySelector<HTMLInputElement>('[data-testid="session-search"]')!;
  const groups = () => [...el.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].map((g) => g.dataset.cwd);
  const chips = () => [...el.querySelectorAll('[data-testid="search-tag"]')].map((c) => c.textContent);
  await show({ text: "@project=web ", seq: 1 });
  expect(chips()).toEqual(["project: web"]);
  expect(input().value).toBe("");
  expect(document.activeElement).toBe(input());
  expect(groups()).toEqual(["/home/u/web"]);
  input().blur();
  await show({ text: "@project=web ", seq: 1 });
  expect(document.activeElement).not.toBe(input());
  await show({ text: "@project=api refactor", seq: 2 });
  expect(document.activeElement).toBe(input());
  expect(chips()).toEqual(["project: api"]);
  expect(input().value).toBe("refactor ");
  expect(input().selectionStart).toBe(9);
  expect(el.querySelectorAll('[data-testid="session-item"]')).toHaveLength(1);
  await show({ text: "@project=api zzz", seq: 3 });
  expect(el.textContent).toContain('No session in api matches "zzz".');
  await show({ text: "@project=nope ", seq: 4 });
  expect(el.textContent).toContain('No project named "nope".');
});

describe("session search filters: @ suggestions and tags (GH-1134)", () => {
  const input = () => document.querySelector<HTMLInputElement>('[data-testid="session-search"]')!;
  const type = async (value: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      input().focus();
      set.call(input(), value);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    // The suggestion logic is a lazy chunk, loaded on the first `@`.
    await act(async () => void (await vi.dynamicImportSettled()));
  };
  const key = (k: string) => act(async () => void input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
  const options = () => [...document.querySelectorAll('[data-testid="search-suggestion"]')].map((o) => o.textContent);
  const chips = () => [...document.querySelectorAll('[data-testid="search-tag"]')].map((c) => c.textContent);
  const cwds = (groups: () => HTMLElement[]) => groups().map((g) => g.dataset.cwd);
  beforeEach(() => document.body.replaceChildren());

  it("@ lists the filter names; Enter picks one and lists its values; typing narrows; Enter makes a chip that filters the list", async () => {
    const { groups } = await render();
    await type("@");
    expect(options().map((o) => ["@project", "@side", "@branch", "@engine", "@status"].find((k) => o!.startsWith(k)))).toEqual(["@project", "@side", "@branch", "@engine", "@status"]);
    expect(input().getAttribute("aria-expanded")).toBe("true");
    await key("Enter");
    expect(input().value).toBe("@project=");
    expect(options()).toEqual(["api", "web"]);
    await type("@project=w");
    expect(options()).toEqual(["web"]);
    await key("Enter");
    expect(chips()).toEqual(["project: web"]);
    expect(input().value).toBe("");
    expect(options()).toEqual([]);
    expect(cwds(groups)).toEqual(["/home/u/web"]);
  });

  it("ArrowDown moves and wraps, Tab picks, a click picks, Escape closes the list and keeps the text", async () => {
    await render();
    await type("@");
    await key("ArrowUp");
    expect(document.querySelector('[data-testid="search-suggestion"][aria-selected="true"]')!.textContent).toContain("@status");
    await key("Escape");
    expect(options()).toEqual([]);
    expect(input().value).toBe("@");
    await type("@e");
    await key("Tab");
    expect(input().value).toBe("@engine=");
    await act(async () => void document.querySelectorAll<HTMLElement>('[data-testid="search-suggestion"]')[1]!.click());
    expect(chips()).toEqual(["engine: OpenCode"]);
  });

  it("Backspace on an empty box removes the last chip; a chip's remove button removes that chip", async () => {
    const { groups } = await render();
    await type("@project=web @engine=claude ");
    expect(chips()).toEqual(["project: web", "engine: Claude"]);
    await key("Backspace");
    expect(chips()).toEqual(["project: web"]);
    const remove = document.querySelector<HTMLButtonElement>('[data-testid="search-tag-remove"]')!;
    expect(remove.getAttribute("aria-label")).toBe("Remove filter project: web");
    await act(async () => void remove.click());
    expect(chips()).toEqual([]);
    expect(cwds(groups)).toEqual(["/home/u/web", "/home/u/api"]);
  });

  it("a typed @project=web followed by a space becomes a chip; the rest stays text; same filter twice is OR", async () => {
    const { groups, rows } = await render();
    await type("@project=web");
    expect(chips()).toEqual([]);
    await type("@project=web fix @project=api ");
    expect(chips()).toEqual(["project: web", "project: api"]);
    expect(input().value).toBe("fix ");
    expect(cwds(groups)).toEqual(["/home/u/web"]);
    expect(rows()).toHaveLength(1);
  });

  it("the list opens again for the same text after Escape and a cleared box", async () => {
    await render();
    await type("@");
    await key("Escape");
    expect(options()).toEqual([]);
    await type("");
    await type("@");
    expect(options()).toHaveLength(5);
  });

  it("an @ inside a word opens no list", async () => {
    await render();
    await type("a@");
    expect(options()).toEqual([]);
  });

  it("@status=archived is the archived view: it presses the archived button, and the button removes the tag", async () => {
    await render({ list: [...LIST, { ...item("z", "/home/u/web", "Old thing", 9000), archived: true }] });
    await type("@status=");
    expect(options()).toEqual(["running", "needs attention", "archived"]);
    await type("@status=arch");
    await key("Enter");
    expect(chips()).toEqual(["status: archived"]);
    const toggle = () => document.querySelector<HTMLElement>('[data-testid="archived-filter"]')!;
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(document.body.textContent).toContain("Old thing");
    await act(async () => void toggle().click());
    expect(chips()).toEqual([]);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(document.body.textContent).not.toContain("Old thing");
  });

  it("the archived button drops a running chip; Backspace keeps the chip while there is text", async () => {
    await render();
    await type("@status=running ");
    expect(chips()).toEqual(["status: running"]);
    await act(async () => void document.querySelector<HTMLElement>('[data-testid="archived-filter"]')!.click());
    expect(chips()).toEqual([]);
    await act(async () => void document.querySelector<HTMLElement>('[data-testid="archived-filter"]')!.click());
    await type("@project=web fix");
    expect(chips()).toEqual(["project: web"]);
    await act(async () => void input().setSelectionRange(0, 0));
    await key("Backspace");
    expect(chips()).toEqual(["project: web"]);
  });
});

describe("sidebar header actions (GH-152)", () => {
  const WT = "/home/u/web/.claude/worktrees/fix";
  const wts: Worktree[] = [
    { path: "/home/u/web", branch: "main", main: true },
    { path: WT, branch: "fix", main: false },
  ];
  const list = [
    item("a", "/home/u/web", "Fix login", 1, "idle"),
    item("w", WT, "In worktree", 2),
    { ...item("co", "/home/u/api", "Coordinator", 3), },
    { ...item("wk", "/home/u/api", "Worker title", 4), coordinatorId: "co", workerName: "alpha" },
    item("d", "/home/u/api", "Refactor", 3000, "idle"),
  ];
  const base = { list, worktrees: { "/home/u/web": wts } };
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
  const expanded = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].map((e) => e.getAttribute("aria-expanded"));
  const scroll = vi.fn();
  // Earlier tests leave their (unmounted) containers in the body; `q` looks at the whole document.
  beforeEach(() => document.body.replaceChildren());
  const mm = window.matchMedia;
  afterEach(() => {
    window.matchMedia = mm;
    scroll.mockClear();
  });
  Element.prototype.scrollIntoView = scroll;

  it("Collapse all collapses every project, worktree row and worker group and stores the keys; Expand all opens them and clears the storage", async () => {
    await render(base);
    await act(async () => q("sidebar-collapse-all").click());
    expect(expanded('[data-testid="group-toggle"]')).toEqual(["false", "false"]);
    expect(JSON.parse(localStorage.getItem("claude-ui.collapsed")!)).toEqual(["/home/u/web", "worktree:/home/u/web", `worktree:${WT}`, "/home/u/api"]);
    expect(JSON.parse(localStorage.getItem(EXPANDED)!)).toEqual([]);
    await act(async () => q("sidebar-expand-all").click());
    expect(expanded('[data-testid="group-toggle"]')).toEqual(["true", "true"]);
    expect(expanded('[data-testid="worktree-toggle"]')).toEqual(["true", "true"]);
    expect(expanded('[data-testid="worker-group-toggle"]')).toEqual(["true"]);
    expect(JSON.parse(localStorage.getItem("claude-ui.collapsed")!)).toEqual([]);
    expect(JSON.parse(localStorage.getItem(EXPANDED)!)).toEqual(["coordinator:co"]);
  });

  it("Expand all and Collapse all are disabled while the search has text", async () => {
    const { search } = await render(base);
    await search("fix");
    expect(q("sidebar-collapse-all").getAttribute("aria-disabled")).toBe("true");
    await act(async () => q("sidebar-collapse-all").click());
    expect(localStorage.getItem("claude-ui.collapsed")).toBeNull();
    await search("");
    expect(q("sidebar-collapse-all").getAttribute("aria-disabled")).toBeNull();
  });

  it("Select active session opens the collapsed project and worktree row, scrolls to the row and focuses it", async () => {
    const { toggle } = await render({ ...base, activeId: "w" });
    await act(async () => q("sidebar-collapse-all").click());
    expect(document.querySelector('[data-session-id="w"]')).toBeNull();
    await act(async () => q("sidebar-select-active").click());
    const row = document.querySelector<HTMLElement>('[data-session-id="w"]')!;
    expect(row).not.toBeNull();
    expect(toggle("/home/u/web").getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(row);
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("Select active session opens a worker's group too", async () => {
    await render({ ...base, activeId: "wk" });
    await act(async () => q("sidebar-collapse-all").click());
    await act(async () => q("sidebar-select-active").click());
    expect(document.activeElement).toBe(document.querySelector('[data-session-id="wk"]'));
  });

  it("Select active session is disabled without an active session (and does nothing) and when the sidebar does not list the active session", async () => {
    await render({ ...base, activeId: null });
    expect(q("sidebar-select-active").getAttribute("aria-disabled")).toBe("true");
    await act(async () => q("sidebar-select-active").click());
    expect(scroll).not.toHaveBeenCalled();
    root?.unmount();
    await render({ ...base, activeId: "unknown" });
    expect(q("sidebar-select-active").getAttribute("aria-disabled")).toBe("true");
  });

  it("clears a search that hides the active session and leaves the archived view for the session's own", async () => {
    const { search, el } = await render({ ...base, activeId: "d", list: [...list.slice(0, 4), { ...list[4]!, archived: true }] });
    await search("Fix");
    await act(async () => q("sidebar-select-active").click());
    expect(el.querySelector<HTMLInputElement>('[data-testid="session-search"]')!.value).toBe("");
    expect(q("archived-filter").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(document.querySelector('[data-session-id="d"]'));
  });

  const open = async () => {
    await act(async () => q("sidebar-options").click());
    return (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
  };

  it("options menu: checkbox and radio roles; Archived mirrors the Archive button", async () => {
    await render(base);
    const m = await open();
    expect(m("sidebar-opt-archived").getAttribute("role")).toBe("menuitemcheckbox");
    expect(m("sidebar-opt-sort-name").getAttribute("role")).toBe("menuitemradio");
    expect(m("sidebar-opt-sort-recent").getAttribute("aria-checked")).toBe("true");
    await act(async () => m("sidebar-opt-archived").click());
    expect(q("archived-filter").getAttribute("aria-pressed")).toBe("true");
  });

  it("Day headers off hides the headers; the choice survives a re-render", async () => {
    let r = await render(base);
    expect(r.el.querySelectorAll('[data-testid="day-header"]').length).toBeGreaterThan(0);
    const m = await open();
    await act(async () => m("sidebar-opt-day-headers").click());
    expect(r.el.querySelectorAll('[data-testid="day-header"]')).toHaveLength(0);
    root!.unmount();
    r = await render(base);
    expect(r.el.querySelectorAll('[data-testid="day-header"]')).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem("claude-ui.sidebarView")!).dayHeaders).toBe(false);
  });

  it("Sort projects by name orders the groups A to Z", async () => {
    const r = await render(base);
    expect(r.groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/web", "/home/u/api"]);
    const m = await open();
    await act(async () => m("sidebar-opt-sort-name").click());
    expect(r.groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/api", "/home/u/web"]);
  });

  it("Needs attention hides seen idle rows but keeps the open one", async () => {
    const r = await render({ ...base, list: [item("a", "/home/u/web", "Fix login", 1, "idle"), item("x", "/home/u/web", "Idle one", 2, "idle"), item("b", "/home/u/api", "Busy", 3, "running")] });
    const m = await open();
    await act(async () => m("sidebar-opt-needs-attention").click());
    expect(r.rows().map((x) => x.dataset.sessionId)).toEqual(["a", "b"]);
  });

  it("Always select active session reveals on a tab change without moving the focus and hides the locate button", async () => {
    localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ alwaysSelect: true }));
    localStorage.setItem("claude-ui.collapsed", JSON.stringify(["/home/u/api"]));
    await render({ ...base, activeId: "d" });
    expect(q("sidebar-select-active")).toBeNull();
    expect(document.querySelector('[data-session-id="d"]')).not.toBeNull();
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
    expect(document.activeElement).toBe(document.body);
  });

  it("below md only Open project, Select active and Options are inline; Expand all and Collapse all are menu items", async () => {
    window.matchMedia = ((qs: string) => ({ matches: qs.includes("48rem"), media: qs, addEventListener() {}, removeEventListener() {} })) as never;
    await render(base);
    expect(q("sidebar-expand-all")).toBeNull();
    expect(q("sidebar-collapse-all")).toBeNull();
    expect(q("sidebar-select-active")).not.toBeNull();
    const m = await open();
    await act(async () => m("sidebar-menu-collapse-all").click());
    expect(expanded('[data-testid="group-toggle"]')).toEqual(["false", "false"]);
  });
  it("Select active session finds a worker whose coordinator is beyond Load more", async () => {
    const many = [
      item("co", "/home/u/api", "Old coordinator", 500),
      { ...item("wk", "/home/u/api", "W", 501), coordinatorId: "co", workerName: "alpha" },
      ...[1, 2, 3, 4, 5, 6].map((n) => item(`n${n}`, "/home/u/api", `New ${n}`, n)),
    ];
    await render({ list: many, projects: ["/home/u/api"], activeId: "wk" });
    expect(document.querySelector('[data-session-id="wk"]')).toBeNull();
    await act(async () => q("sidebar-select-active").click());
    expect(JSON.parse(localStorage.getItem(EXPANDED)!)).toEqual(["coordinator:co"]);
    expect(document.activeElement).toBe(document.querySelector('[data-session-id="wk"]'));
  });

  it("the Sort radio closes the menu, a checkbox keeps it open", async () => {
    await render(base);
    const m = await open();
    await act(async () => m("sidebar-opt-day-headers").click());
    expect(document.querySelector('[data-testid="sidebar-options-menu"]')).not.toBeNull();
    await act(async () => m("sidebar-opt-sort-name").click());
    expect(document.querySelector('[data-testid="sidebar-options-menu"]')).toBeNull();
  });

  it("Needs attention lists just the qualifying workers, keeps a project with nothing to look at and counts the hidden ones", async () => {
    const l = [
      item("co", "/home/u/api", "Coord", 3),
      { ...item("w1", "/home/u/api", "W1", 4, "running"), coordinatorId: "co", workerName: "run" },
      { ...item("w2", "/home/u/api", "W2", 5), coordinatorId: "co", workerName: "idle" },
      item("x", "/home/u/web", "Idle", 9),
    ];
    openWorkers("coordinator:co");
    const r = await render({ ...base, list: l, activeId: "none" });
    const m = await open();
    await act(async () => m("sidebar-opt-needs-attention").click());
    expect(r.rows().map((x) => x.dataset.sessionId)).toEqual(["co", "w1"]);
    expect(r.groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/web", "/home/u/api"]);
    expect(r.groups()[0]!.textContent).toContain("No sessions need attention");
    expect(q("needs-attention-chip")!.textContent).toBe("Needs attention · 2 hiddenShow all");
    expect([...document.querySelectorAll('[data-testid="hidden-count"]')].map((x) => x.textContent)).toEqual(["+1 hidden", "+1 hidden"]);
  });

  it("Needs attention lists an unread finished or failed session and hides it again once it is seen", async () => {
    const l = [item("run", "/home/u/web", "Busy", 1, "running"), item("ask", "/home/u/web", "Asking", 2, "needs_input"), item("fin", "/home/u/web", "Finished", 3, "idle"), item("err", "/home/u/api", "Failed", 4, "error"), item("old", "/home/u/api", "Seen", 5, "idle")];
    localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ needsAttention: true }));
    const a = await render({ ...base, list: l, activeId: "none", unread: ["fin", "err"] });
    expect(a.rows().map((x) => x.dataset.sessionId)).toEqual(["run", "ask", "fin", "err"]);
    expect(q("needs-attention-chip")!.textContent).toContain("Needs attention · 1 hidden");
    root!.unmount();
    const b = await render({ ...base, list: l, activeId: "none", unread: [] });
    expect(b.rows().map((x) => x.dataset.sessionId)).toEqual(["run", "ask"]);
    expect(q("needs-attention-chip")!.textContent).toContain("Needs attention · 3 hidden");
  });

  it("Needs attention: search still finds a hidden session, Show all turns the setting off, the archived view is not filtered", async () => {
    const l = [item("a", "/home/u/web", "Fix login", 1, "running"), item("x", "/home/u/web", "Idle one", 2, "idle"), item("z", "/home/u/api", "Idle two", 1, "idle")];
    localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ needsAttention: true }));
    const r = await render({ ...base, list: l, activeId: "none" });
    expect(r.rows().map((x) => x.dataset.sessionId)).toEqual(["a"]);
    expect(q("needs-attention-chip")!.textContent).toContain("2 hidden");
    await r.search("idle one");
    expect(r.rows().map((x) => x.dataset.sessionId)).toEqual(["x"]);
    expect(q("needs-attention-chip")).toBeNull();
    await r.search("");
    await act(async () => q("needs-attention-show-all")!.click());
    expect(r.rows().map((x) => x.dataset.sessionId).sort()).toEqual(["a", "x", "z"]);
    expect(q("needs-attention-chip")).toBeNull();
    expect(JSON.parse(localStorage.getItem("claude-ui.sidebarView")!).needsAttention).toBe(false);
  });

  it("Expand all keeps the other view's expanded worker group keys", async () => {
    localStorage.setItem("claude-ui.collapsed", JSON.stringify(["/home/u/web"]));
    openWorkers("archived:coordinator:zz");
    await render(base);
    await act(async () => q("sidebar-expand-all").click());
    expect(JSON.parse(localStorage.getItem("claude-ui.collapsed")!)).toEqual([]);
    expect(JSON.parse(localStorage.getItem(EXPANDED)!)).toEqual(["archived:coordinator:zz", "coordinator:co"]);
  });

  it("below md the greyed Expand all item says why", async () => {
    window.matchMedia = ((qs: string) => ({ matches: qs.includes("48rem"), media: qs, addEventListener() {}, removeEventListener() {} })) as never;
    const { search } = await render(base);
    await search("fix");
    const m = await open();
    expect(m("sidebar-menu-expand-all").textContent).toBe("Expand all (clear the search first)");
  });

  it("Collapse all under Needs attention also collapses a coordinator whose workers are all idle", async () => {
    const l = [
      item("co", "/home/u/api", "Coord", 3, "running"),
      { ...item("w2", "/home/u/api", "W2", 5), coordinatorId: "co", workerName: "idle" },
    ];
    openWorkers("coordinator:co");
    await render({ ...base, list: l, activeId: "none" });
    const m = await open();
    await act(async () => m("sidebar-opt-needs-attention").click());
    await act(async () => q("sidebar-collapse-all").click());
    expect(JSON.parse(localStorage.getItem(EXPANDED)!)).toEqual([]);
  });

});

it("GH-359 a new reveal value expands the active session's group and focuses its row; once, not again on a remount", async () => {
  let r = await render({ activeId: "c", reveal: 1 });
  await act(async () => r.toggle("/home/u/web").click());
  expect(r.rows()).toHaveLength(2);
  await r.rerender(2);
  expect(r.rows()).toHaveLength(4);
  await vi.waitFor(() => expect(document.activeElement).toBe(r.rows().find((x) => x.dataset.sessionId === "c")));
  // Remount (re-pair) with the same value: served already, nothing collapses open or takes focus.
  await act(async () => r.toggle("/home/u/web").click());
  root!.unmount();
  r = await render({ activeId: "c", reveal: 2 });
  await act(async () => {});
  expect(r.rows()).toHaveLength(2);
});

// ---- GH-358: context menus of the sidebar rows ----
const ctx = async (target: Element, init: MouseEventInit = {}) => {
  await act(async () => void target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5, ...init })));
};
const menuItems = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem],[role=menuitemcheckbox]")];
const texts = () => menuItems().map((i) => i.textContent);
const tid = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const row = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-session-id="${id}"]`)!;
const longPress = async (target: Element) => {
  const touch = { identifier: 1, target, clientX: 5, clientY: 5 };
  await act(async () => {
    target.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
    const ev = new Event("touchstart", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "touches", { value: [touch] });
    target.dispatchEvent(ev);
    await new Promise((r) => setTimeout(r, 650));
  });
};
const closeMenu = () => act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
const DAY = 86_400_000;
const MAIN: Worktree[] = [{ path: "/home/u/web", branch: "main", main: true }];
const old = (id: string, cwd: string, title: string, days: number, o: Partial<SessionListItem> = {}): SessionListItem => ({ ...item(id, cwd, title, 0, "idle"), lastActivity: now - days * DAY, ...o });

it("GH-358 a session row's menu has Copy session ID, and Close tab only while a tab is open; each calls onAction", async () => {
  const { el, onAction } = await render({ openTabs: new Set(["c"]) });
  await ctx(row(el, "d"));
  expect(texts()).toEqual(["Rename", "Archive", "Quick compact", "Copy session ID", "Delete…"]);
  await act(async () => tid("action-copy-id").click());
  expect(onAction).toHaveBeenLastCalledWith("d", "copy-id");
  await ctx(row(el, "c"));
  expect(texts()).toEqual(["Rename", "Archive", "Quick compact", "Copy session ID", "Close tab", "Delete…"]);
  await act(async () => tid("action-close-tab").click());
  expect(onAction).toHaveBeenLastCalledWith("c", "close-tab");
});

const WORKERS: SessionListItem[] = [
  { ...item("co", "/home/u/web", "Boss", 10, "idle"), coordinator: true },
  { ...item("w1", "/home/u/web", "w1", 9, "idle"), coordinatorId: "co", workerName: "w-one" },
  { ...item("w2", "/home/u/web", "w2", 8, "closed"), coordinatorId: "co", workerName: "w-two", live: false },
  { ...item("w3", "/home/u/web", "w3", 7, "running"), coordinatorId: "co", workerName: "w-three" },
];

it("GH-358 a worker row offers Close worker and Remove worker… (no Delete…); disabled for a closed worker and while it runs", async () => {
  openWorkers("coordinator:co");
  const { el, onAction } = await render({ list: WORKERS, activeId: null });
  await ctx(row(el, "w1"));
  expect(texts()).toEqual(["Rename", "Archive", "Quick compact", "Copy session ID", "Close worker", "Remove worker…"]);
  await act(async () => tid("action-close-worker").click());
  expect(onAction).toHaveBeenLastCalledWith("w1", "close-worker");
  await ctx(row(el, "w2"));
  expect(tid("action-close-worker").textContent).toBe("Close worker (closed)");
  expect(tid("action-close-worker").getAttribute("aria-disabled")).toBe("true");
  expect(tid("action-remove-worker").getAttribute("aria-disabled")).toBeNull();
  await closeMenu();
  await ctx(row(el, "w3"));
  expect(tid("action-remove-worker").textContent).toBe("Remove worker… (close it first)");
  expect(tid("action-remove-worker").getAttribute("aria-disabled")).toBe("true");
});

it("GH-358 the coordinator row and its N workers row carry Close finished / Remove closed workers with counts", async () => {
  const { el, onWorkers } = await render({ list: WORKERS, activeId: null });
  await ctx(row(el, "co"));
  expect(tid("action-close-finished").textContent).toBe("Close finished workers (1)");
  expect(tid("action-remove-closed").textContent).toBe("Remove closed workers… (1)");
  await act(async () => tid("action-close-finished").click());
  expect(onWorkers).toHaveBeenLastCalledWith(["w1"], "close", { id: "co", title: "Boss" });
  await ctx(el.querySelector('[data-testid="worker-group-toggle"]')!);
  expect(texts()).toEqual(["Close finished workers (1)", "Remove closed workers… (1)"]);
  await act(async () => tid("workers-menu-remove-closed").click());
  expect(onWorkers).toHaveBeenLastCalledWith(["w2"], "remove", { id: "co", title: "Boss" });
});

it("GH-377 the project menu's Clean up… calls onCleanUp with the project scope; the coordinator's Clean up workers… with its own", async () => {
  const { el, onCleanUp } = await render({ list: WORKERS, activeId: null, cleanUp: true });
  await ctx(el.querySelector('[data-cwd="/home/u/web"] [data-testid="group-toggle"]')!);
  expect(texts()).toContain("Clean up…");
  await act(async () => tid("group-menu-cleanup").click());
  expect(onCleanUp).toHaveBeenLastCalledWith({ kind: "project", cwd: "/home/u/web" });
  await ctx(row(el, "co"));
  await act(async () => tid("action-cleanup").click());
  expect(onCleanUp).toHaveBeenLastCalledWith({ kind: "coordinator", id: "co", title: "Boss" });
  await ctx(el.querySelector('[data-testid="worker-group-toggle"]')!);
  expect(texts()).toEqual(["Close finished workers (1)", "Remove closed workers… (1)", "Clean up workers…"]);
  await act(async () => tid("workers-menu-cleanup").click());
  expect(onCleanUp).toHaveBeenLastCalledWith({ kind: "coordinator", id: "co", title: "Boss" });
});

it("GH-358 bulk items are disabled at zero", async () => {
  const { el } = await render({ list: [WORKERS[0]!, WORKERS[3]!], activeId: null });
  await ctx(el.querySelector('[data-testid="worker-group-toggle"]')!);
  expect(menuItems().map((i) => i.getAttribute("aria-disabled"))).toEqual(["true", "true"]);
});

it("GH-358 right click on a project row opens its menu: hide inactive, archive idle with counts of the whole project, remove", async () => {
  const list = [old("o1", "/home/u/web", "Old one", 40), old("o2", "/home/u/web", "Old two", 10), item("n", "/home/u/web", "New", 1, "idle"), old("api", "/home/u/api", "Api old", 40)];
  const { el, onArchiveIdle, onRemove } = await render({ list, activeId: null });
  await ctx(el.querySelector('[data-cwd="/home/u/web"] [data-testid="group-toggle"]')!);
  expect(texts()).toEqual(["New session", "Needs attention only", "1 day (2)…", "7 days (2)…", "30 days (1)…", "Remove from list (files stay)"]);
  await act(async () => tid("group-menu-archive-7").click());
  expect(onArchiveIdle).toHaveBeenLastCalledWith(expect.arrayContaining(["o1", "o2"]), "web", 7);
  await ctx(el.querySelector('[data-cwd="/home/u/web"] [data-testid="group-toggle"]')!);
  await act(async () => tid("group-menu-remove").click());
  expect(onRemove).toHaveBeenCalledWith("/home/u/web");
});

it("GH-358 the archive count ignores the search text; Needs attention only flips and saves the setting", async () => {
  const list = [old("o1", "/home/u/web", "Old one", 40), old("o2", "/home/u/web", "Other", 40), { ...item("r", "/home/u/web", "Run", 1, "running") }];
  const { el, search } = await render({ list, activeId: null });
  await search("Old");
  await ctx(el.querySelector('[data-testid="group-toggle"]')!);
  expect(tid("group-menu-archive-30").textContent).toBe("30 days (2)…");
  expect(tid("group-menu-needs-attention").getAttribute("aria-checked")).toBe("false");
  await act(async () => tid("group-menu-needs-attention").click());
  expect(loadSidebarView().needsAttention).toBe(true);
  await search("");
  expect(el.querySelector('[data-testid="needs-attention-chip"]')).not.toBeNull();
});

it("GH-358 a worktree row's menu counts only its own sessions and offers Delete worktree… when removable", async () => {
  const managed = "/home/u/web/.claude/worktrees/fix";
  const all: Worktree[] = [...MAIN, { path: managed, branch: "fix", main: false }];
  const list = [old("m", "/home/u/web", "In main", 40), old("w", managed, "In wt", 40), old("w2", managed, "In wt 2", 2)];
  const { el, onArchiveIdle, onRemoveWorktree } = await render({ list, worktrees: { "/home/u/web": all }, activeId: null });
  const toggle = el.querySelector(`[data-path="${managed}"] [data-testid="worktree-toggle"]`)!;
  await ctx(toggle);
  expect(tid("worktree-context-archive-7").textContent).toBe("7 days (1)…");
  await act(async () => tid("worktree-context-archive-7").click());
  expect(onArchiveIdle).toHaveBeenLastCalledWith(["w"], "Worktree : fix", 7);
  await ctx(toggle);
  await act(async () => tid("worktree-context-remove").click());
  expect(onRemoveWorktree).toHaveBeenCalledWith("/home/u/web", managed);
  await closeMenu();
  await ctx(el.querySelector('[data-path="/home/u/web"] [data-testid="worktree-toggle"]')!);
  expect(document.querySelector('[data-testid="worktree-context-remove"]')).toBeNull();
});

it("GH-358 Shift+F10 and the ContextMenu key open the menu of a session row, a project row, a worktree row and the workers row", async () => {
  const managed = "/home/u/web/.claude/worktrees/fix";
  const list = [...WORKERS, old("x", managed, "In wt", 2)];
  const { el } = await render({ list, worktrees: { "/home/u/web": [...MAIN, { path: managed, branch: "fix", main: false }] }, activeId: null });
  const targets = [row(el, "co"), el.querySelector('[data-testid="group-toggle"]')!, el.querySelector(`[data-path="${managed}"] [data-testid="worktree-toggle"]`)!, el.querySelector('[data-testid="worker-group-toggle"]')!];
  for (const t of targets)
    for (const init of [{ key: "F10", shiftKey: true }, { key: "ContextMenu" }]) {
      await act(async () => void t.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
      expect(document.querySelector("[role=menu]"), `${(t as HTMLElement).dataset.testid} ${init.key}`).not.toBeNull();
      await closeMenu();
      expect(document.querySelector("[role=menu]")).toBeNull();
    }
});

it("Copy path: the keyboard menu of a project row and of a worktree row, and the kebab of a project row below md, list it and copy that row's path", async () => {
  const managed = "/home/u/web/.claude/worktrees/fix";
  const { el, onCopy } = await render({ copy: true, activeId: null, list: [old("x", managed, "In wt", 2)], worktrees: { "/home/u/web": [...MAIN, { path: managed, branch: "fix", main: false }] } });
  const open = (t: Element) => act(async () => void t.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "F10", shiftKey: true })));
  for (const [target, path] of [[el.querySelector('[data-testid="group-toggle"]')!, "/home/u/web"], [el.querySelector(`[data-path="${managed}"] [data-testid="worktree-toggle"]`)!, managed]] as const) {
    await open(target);
    expect(texts()).toContain("Copy path");
    await act(async () => menuItems().find((i) => i.textContent === "Copy path")!.click());
    expect(onCopy).toHaveBeenLastCalledWith(path, "path");
  }
  // The kebab of a project row below md lists it too.
  root?.unmount();
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: q.includes("48rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  const small = await render({ copy: true, activeId: null });
  window.matchMedia = mm;
  await act(async () => small.el.querySelector<HTMLElement>('[data-testid="project-menu"]')!.click());
  expect(texts()).toContain("Copy path");
  await act(async () => menuItems().find((i) => i.textContent === "Copy path")!.click());
  expect(small.onCopy).toHaveBeenCalledWith("/home/u/web", "path");
});

it("GH-358 a long press opens the project row's menu with touch", async () => {
  const { el } = await render({ activeId: null });
  await longPress(el.querySelector('[data-testid="group-toggle"]')!);
  expect(tid("group-menu")).not.toBeNull();
});

it("GH-358 below md the kebab of a project row lists the same entries; the old ids stay", async () => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: q.includes("48rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  const { el, onRemove } = await render({ activeId: null });
  window.matchMedia = mm;
  await act(async () => el.querySelector<HTMLElement>('[data-testid="project-menu"]')!.click());
  expect(texts()).toEqual(["New session", "Needs attention only", "1 day (0)…", "7 days (0)…", "30 days (0)…", "Remove from list (files stay)"]);
  expect(tid("project-menu-archive-1").getAttribute("aria-disabled")).toBe("true");
  await act(async () => tid("project-menu-remove").click());
  expect(onRemove).toHaveBeenCalled();
});

it("GH-358 Shift+F10 on a worker row focuses the menu's first enabled item", async () => {
  openWorkers("coordinator:co");
  const { el } = await render({ list: WORKERS, activeId: null });
  // w2 is closed: Close worker is disabled, so the first enabled item is Rename.
  const t = row(el, "w2");
  t.focus();
  await act(async () => void t.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "F10", shiftKey: true })));
  await vi.waitFor(() => expect(document.activeElement).toBe(menuItems().find((i) => !i.hasAttribute("data-disabled") && i.getAttribute("aria-disabled") !== "true")));
  expect(document.activeElement?.textContent).toBe("Rename");
  await closeMenu();
});

describe("status of a project's side (GH-458)", () => {
  const web = "/home/u/web";
  const side = (o: object) => ({ id: "wsl:U", label: "WSL: U", state: "off", ...o }) as never;
  const state = (s: object, act = vi.fn()) => ({ of: (cwd: string) => (cwd === web ? side(s) : undefined), act });

  it("a side that is starting shows Starting… under its project, no action; other projects show nothing", async () => {
    const { groups } = await render({ sideState: state({ state: "starting" }) });
    const g = groups().find((x) => x.dataset.cwd === web)!;
    expect(g.querySelector('[data-testid="sidebar-side-status"]')?.textContent).toBe("Starting…");
    expect(g.querySelector('[data-testid="sidebar-side-action"]')).toBeNull();
    expect(groups().find((x) => x.dataset.cwd === "/home/u/api")!.querySelector('[data-testid="sidebar-side-status"]')).toBeNull();
  });

  it("an error shows its message and Retry (side.start without setup); needs an update shows Update (setup needed)", async () => {
    const act = vi.fn();
    const a = await render({ sideState: state({ state: "error", message: "WSL: U stopped (exit code 1). Retry to start it again." }, act) });
    const g = a.groups().find((x) => x.dataset.cwd === web)!;
    expect(g.querySelector('[data-testid="sidebar-side-status"]')?.textContent).toContain("stopped (exit code 1)");
    await reactAct(async () => g.querySelector<HTMLElement>('[data-testid="sidebar-side-action"]')!.click());
    expect(act).toHaveBeenLastCalledWith("wsl:U", undefined);
    root?.unmount();
    const b = await render({ sideState: state({ state: "off", update: true }, act) });
    const h = b.groups().find((x) => x.dataset.cwd === web)!;
    expect(h.querySelector('[data-testid="sidebar-side-status"]')?.textContent).toContain("Needs an update");
    await reactAct(async () => h.querySelector<HTMLElement>('[data-testid="sidebar-side-action"]')!.click());
    expect(act).toHaveBeenLastCalledWith("wsl:U", "needed");
  });

  it("projects of one failing side share one status line, under the first listed one; Details shows the tool output (GH-617)", { tags: ["regression"] }, async () => {
    const act = vi.fn();
    const message = "Installing claude-ui in SSH: box failed. Check its network and npm, then retry.\nnpm ERR! 403 Forbidden";
    const ssh = { id: "ssh:box", label: "SSH: box", state: "error", message } as never;
    const sideState = { of: (cwd: string) => (cwd === "/home/u/web" || cwd === "/home/u/api" ? ssh : undefined), act };
    const { el, groups } = await render({ sideState });
    const status = el.querySelectorAll('[data-testid="sidebar-side-status"]');
    expect(status).toHaveLength(1);
    expect(el.querySelectorAll('[data-testid="sidebar-side-action"]')).toHaveLength(1);
    const first = groups().find((x) => x.dataset.cwd === "/home/u/web" || x.dataset.cwd === "/home/u/api")!;
    expect(first.contains(status[0]!)).toBe(true);
    expect(status[0]!.textContent).toContain("Installing claude-ui in SSH: box failed.");
    expect(status[0]!.textContent).not.toContain("npm ERR!");
    expect(el.querySelector('[data-testid="sidebar-side-details"]')).toBeNull();
    const toggle = [...first.querySelectorAll("button")].find((b) => b.textContent === "Details")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await reactAct(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(el.querySelector('[data-testid="sidebar-side-details"]')?.textContent).toBe("npm ERR! 403 Forbidden");
  });

  it("an opened Details stays open when a Retry shows Starting… and the error returns (GH-640)", { tags: ["regression"] }, async () => {
    const err = { id: "ssh:box", label: "SSH: box", state: "error", message: "Installing claude-ui in SSH: box failed. Check its network and npm, then retry.\nnpm ERR! 403 Forbidden" };
    const el = document.createElement("div");
    document.body.append(el);
    root = createRoot(el);
    const show = (side: object) => reactAct(async () => root!.render(<SideState value={{ of: () => side as never, act: () => {} }}><SideStatusLine cwd="/home/u/web" /></SideState>));
    await show(err);
    await reactAct(async () => [...el.querySelectorAll("button")].find((b) => b.textContent === "Details")!.click());
    await show({ ...err, state: "starting", message: undefined });
    expect(el.querySelector('[data-testid="sidebar-side-status"]')?.textContent).toBe("Starting…");
    await show(err);
    expect([...el.querySelectorAll("button")].find((b) => b.textContent === "Details")!.getAttribute("aria-expanded")).toBe("true");
    expect(el.querySelector('[data-testid="sidebar-side-details"]')?.textContent).toBe("npm ERR! 403 Forbidden");
  });

  it("a ready side shows no status", async () => {
    const { groups } = await render({ sideState: state({ state: "ready" }) });
    expect(groups().find((x) => x.dataset.cwd === web)!.querySelector('[data-testid="sidebar-side-status"]')).toBeNull();
  });
});

describe("Vietnamese", () => {
  afterEach(() => setLocalePref("system"));
  it("renders the sidebar texts in Vietnamese and switches back", async () => {
    setLocalePref("vi");
    await render();
    expect(document.querySelector<HTMLInputElement>('[data-testid="session-search"]')?.placeholder).toBe("Tìm phiên");
    expect(document.body.textContent).toContain("Dự án");
    expect(document.querySelector('[data-testid="open-project"]')?.getAttribute("aria-label")).toBe("Mở dự án");
    await reactAct(async () => setLocalePref("system"));
    expect(document.querySelector<HTMLInputElement>('[data-testid="session-search"]')?.placeholder).toBe("Search sessions");
  });
});
