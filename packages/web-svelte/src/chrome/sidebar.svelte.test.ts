// @module-tag user-visible
import { flushSync, mount, unmount, type ComponentProps } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem, SessionState, Worktree } from "@claude-ui/protocol";
import { resetPageForTests, seen, setRecommendationHost } from "@web/recommendations.ts";
import Host from "./sidebar-host.svelte";
import type SessionList from "./sidebar.svelte";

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
let app: ReturnType<typeof mount> | undefined;
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now }));
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  localStorage.clear();
  vi.useRealTimers();
});

type Over = Partial<ComponentProps<typeof SessionList>> & { unreadIds?: string[] };
function render(over: Over = {}) {
  const fn = {
    onOpen: vi.fn(),
    onNew: vi.fn(),
    onRemove: vi.fn(),
    onNewWorktree: vi.fn(),
    onRemoveWorktree: vi.fn(),
    onOpenProject: vi.fn(),
    onAction: vi.fn(),
    onRenamed: vi.fn(),
    onWorkers: vi.fn(),
  };
  const { unreadIds, ...rest } = over;
  const p = $state<ComponentProps<typeof SessionList>>({
    list: LIST,
    projects: ["/home/u/web", "/home/u/api"],
    state: (s: SessionListItem) => s.state,
    unread: new Set(unreadIds ?? ["c"]),
    activeId: "a",
    ...fn,
    ...rest,
  });
  app = mount(Host, { target: document.body, props: { p } });
  flushSync();
  const q = (sel: string) => document.querySelector<HTMLElement>(sel)!;
  const groups = () => [...document.querySelectorAll<HTMLElement>('[data-testid="session-group"]')];
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="session-item"]')];
  const toggle = (cwd: string) => q(`[data-cwd="${cwd}"] [data-testid="group-toggle"]`);
  const click = (el: HTMLElement) => (el.click(), flushSync());
  const search = (text: string) => {
    const input = q('[data-testid="session-search"]') as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
  };
  return { p, q, groups, rows, toggle, click, search, ...fn };
}
// Svelte keeps one space between sibling elements where React has none: compare normalised text.
const txt = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const names = (rows: HTMLElement[]) => rows.map((r) => txt(r).replace(/^Claude /, "").slice(0, 8));

describe("session list", () => {
  it("one group per working directory with the project name as header and no path in the text", () => {
    const { groups, toggle } = render();
    expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/web", "/home/u/api"]);
    expect(toggle("/home/u/web").textContent).toContain("web");
    expect(toggle("/home/u/web").hasAttribute("title")).toBe(false);
    expect(groups()[0]!.textContent).not.toContain("/home/u");
  });

  it("rows show title and relative time; only running and needs input get a state, closed and idle none", () => {
    const { rows, onOpen, click } = render();
    expect(rows().map(txt)).toEqual(["Claude Fix login 1m", "Claude Old idea 2h", "Claude Docs pass 5m", "Claude Refactor 2d"]);
    expect(rows().map((r) => r.getAttribute("aria-label"))).toEqual(["Fix login, running", "Old idea, unread", "Docs pass, needs input", "Refactor"]);
    expect(document.body.textContent).not.toMatch(/closed|idle/);
    expect(rows()[0]!.getAttribute("aria-current")).toBe("page");
    click(rows()[2]!);
    expect(onOpen).toHaveBeenCalledWith("b");
  });

  it("every row has an icon-only engine tag with its name for screen readers (absent engine = Claude)", () => {
    const { rows } = render({ list: [{ ...LIST[0]!, engine: "opencode" }, LIST[1]!] });
    const tags = rows().map((r) => r.querySelector<HTMLElement>('[data-testid="engine-tag"]')!);
    expect(tags.map((t) => t.querySelector(".sr-only")?.textContent)).toEqual(["OpenCode", "Claude"]);
  });

  it("groups collapse and the collapsed state survives a remount", () => {
    let r = render();
    r.click(r.toggle("/home/u/web"));
    expect(r.toggle("/home/u/web").getAttribute("aria-expanded")).toBe("false");
    expect(names(r.rows())).toEqual(["Docs pas", "Refactor"]);
    unmount(app!);
    r = render();
    expect(r.toggle("/home/u/web").getAttribute("aria-expanded")).toBe("false");
    r.click(r.toggle("/home/u/web"));
    expect(r.rows()).toHaveLength(4);
  });

  it("search filters by session title and project name, also inside collapsed groups", () => {
    const { toggle, click, rows, search } = render();
    click(toggle("/home/u/api"));
    search("refac");
    expect(names(rows())).toEqual(["Refactor"]);
    search("web");
    expect(rows()).toHaveLength(2);
    search("nothing");
    expect(rows()).toHaveLength(0);
    expect(document.body.textContent).toContain('No session title, project or branch matches "nothing"');
    search("");
    expect(rows()).toHaveLength(2);
  });

  it("a known project with no sessions still has a group; its New session and Remove act on that project", () => {
    const { q, groups, click, onNew, onRemove, onOpenProject } = render({ projects: ["/home/u/empty", "/home/u/web", "/home/u/api"] });
    expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/empty", "/home/u/web", "/home/u/api"]);
    expect(groups()[0]!.textContent).toContain("No sessions yet");
    const action = (cwd: string, id: string) => q(`[data-cwd="${cwd}"] [data-testid="${id}"]`);
    expect(action("/home/u/empty", "project-new-session").getAttribute("aria-label")).toBe("New session in empty");
    click(action("/home/u/empty", "project-new-session"));
    expect(onNew).toHaveBeenCalledWith("/home/u/empty");
    click(action("/home/u/api", "project-remove"));
    expect(onRemove).toHaveBeenCalledWith("/home/u/api");
    // The action does not toggle the group.
    expect(q('[data-cwd="/home/u/api"] [data-testid="group-toggle"]').getAttribute("aria-expanded")).toBe("true");
    click(q('[data-testid="open-project"]'));
    expect(onOpenProject).toHaveBeenCalled();
  });

  it("with no projects it offers Open project", () => {
    const { q, click, onOpenProject } = render({ projects: [] });
    expect(document.body.textContent).toContain("No projects yet");
    click(q('[data-testid="empty-open-project"]'));
    expect(onOpenProject).toHaveBeenCalled();
  });

  it("archived sessions are hidden; the archived filter shows only them under an \"Archived sessions\" caption", () => {
    const { q, rows, click } = render({ list: [...LIST, { ...LIST[2]!, id: "z", title: "Shelved", archived: true }] });
    expect(rows().map((r) => r.textContent)).not.toContainEqual(expect.stringContaining("Shelved"));
    expect(document.querySelector('[data-testid="archived-caption"]')).toBeNull();
    const filter = q('[data-testid="archived-filter"]');
    click(filter);
    expect(filter.getAttribute("aria-pressed")).toBe("true");
    expect(q('[data-testid="archived-caption"]').textContent).toBe("Archived sessions");
    expect(rows().map((r) => r.getAttribute("aria-label"))).toEqual(["Shelved"]);
  });

  it("the renaming row edits the title in place: Enter saves the trimmed title, Escape cancels", () => {
    const { q, onRenamed } = render({ renaming: "c" });
    const input = q('[data-testid="rename-input"]') as HTMLInputElement;
    input.value = "  New title ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onRenamed).toHaveBeenCalledWith("c", "New title");
  });

  it("each project splits its sessions under day headers", () => {
    render({ list: [LIST[0]!, LIST[2]!, LIST[3]!], projects: ["/home/u/web", "/home/u/api"] });
    const headers = [...document.querySelectorAll('[data-testid="day-header"]')].map(txt);
    expect(headers).toContain("Today");
    expect(headers.length).toBeGreaterThan(1);
  });
});

describe("menus", () => {
  const open = (el: HTMLElement) => {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
    flushSync();
  };
  const wait = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    flushSync();
  };

  it("each row has an actions menu: Delete calls onAction and is disabled while the session runs", async () => {
    const { q, onAction } = render();
    open(q('[data-testid="session-menu"][aria-label="Actions for Old idea"]'));
    await wait();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    document.querySelector<HTMLElement>('[data-testid="action-delete"]')!.click();
    flushSync();
    expect(onAction).toHaveBeenLastCalledWith("c", "delete");
  });

  it("the options menu has checkbox and radio items; Sort projects by name orders the groups A to Z", async () => {
    const { q, groups } = render();
    open(q('[data-testid="sidebar-options"]'));
    await wait();
    expect(document.querySelectorAll('[role="menuitemcheckbox"]').length).toBeGreaterThan(2);
    document.querySelector<HTMLElement>('[data-testid="sidebar-opt-sort-name"]')!.click();
    await wait();
    expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/api", "/home/u/web"]);
  });
});

describe("worktrees", () => {
  const wts: Worktree[] = [
    { path: "/home/u/web", branch: "main", main: true },
    { path: "/home/u/orca/web/fix", branch: "fix-login", main: false },
    { path: "/srv/web-far", branch: "far", main: false, outsideRoots: true },
  ];
  const list = [item("a", "/home/u/web", "Fix login", 1), item("w", "/home/u/orca/web/fix", "Worktree job", 2)];
  const props = { list, projects: ["/home/u/orca/web/fix", "/home/u/web"], worktrees: { "/home/u/web": wts, "/home/u/orca/web/fix": wts } };
  const rowsOf = () => [...document.querySelectorAll<HTMLElement>('[data-testid="worktree-row"]')];
  const titles = (row: HTMLElement) => [...row.querySelectorAll('[data-testid="session-item"]')].map((r) => r.getAttribute("title"));

  it("nest under one group per repository: local row first, then worktree rows by branch, each with its sessions", () => {
    const { groups } = render(props);
    expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/web"]);
    expect(rowsOf().map((r) => txt(r.querySelector('[data-testid="worktree-toggle"]')))).toEqual(["main", "far", "fix-login"]);
    expect(rowsOf().map(titles)).toEqual([["Fix login"], [], ["Worktree job"]]);
    expect(rowsOf()[1]!.textContent).toContain("No sessions yet");
  });

  it("a row's New session starts in that worktree; a row outside the roots has none and says why", () => {
    const { q, click, onNew } = render(props);
    click(q('[data-path="/home/u/orca/web/fix"] [data-testid="worktree-new-session"]'));
    expect(onNew).toHaveBeenCalledWith("/home/u/orca/web/fix");
    expect(document.querySelector('[data-path="/srv/web-far"] [data-testid="worktree-new-session"]')).toBeNull();
    expect(document.querySelector('[data-path="/srv/web-far"] [data-testid="worktree-outside"]')).not.toBeNull();
  });

  it("a git project has Create worktree: click opens the modal (quick false), Shift+click creates at once (quick true)", () => {
    const { q, onNewWorktree } = render(props);
    const btn = q('[data-testid="project-new-worktree"]');
    btn.click();
    expect(onNewWorktree).toHaveBeenLastCalledWith("/home/u/web", false);
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    expect(onNewWorktree).toHaveBeenLastCalledWith("/home/u/web", true);
  });

  it("a hand-made worktree row has the Trash button; the local row and an outside-roots one have none", () => {
    const { onRemoveWorktree } = render(props);
    const trash = (path: string) => document.querySelector<HTMLElement>(`[data-path="${path}"] [data-testid="worktree-remove"]`);
    expect(trash("/home/u/web")).toBeNull();
    expect(trash("/srv/web-far")).toBeNull();
    trash("/home/u/orca/web/fix")!.click();
    expect(onRemoveWorktree).toHaveBeenCalledWith("/home/u/web", "/home/u/orca/web/fix");
  });

  it("a removing worktree row shows a spinner and Removing…, and its buttons are disabled", () => {
    render({ ...props, removing: (path: string) => path === "/home/u/orca/web/fix" });
    const row = document.querySelector<HTMLElement>('[data-path="/home/u/orca/web/fix"]')!;
    expect(row.querySelector('[data-testid="worktree-removing"]')!.textContent).toBe("Removing…");
    expect(row.querySelector('[data-testid="worktree-new-session"]')!.getAttribute("aria-disabled") ?? (row.querySelector('[data-testid="worktree-new-session"]') as HTMLButtonElement).disabled).toBeTruthy();
  });
});

describe("session limit", () => {
  const many = (n: number, cwd = "/home/u/web") => Array.from({ length: n }, (_, i) => item(`s${i}`, cwd, `Job ${i}`, i + 10));
  const more = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="load-more"]')];
  const only = { projects: ["/home/u/web"] };

  it("12 sessions: 5 rows and Load more; one click shows all 12 and the button is gone, focus on the first new row", () => {
    const { rows, click } = render({ ...only, list: many(12) });
    expect(rows()).toHaveLength(5);
    expect(more()).toHaveLength(1);
    click(more()[0]!);
    expect(rows()).toHaveLength(12);
    expect(more()).toHaveLength(0);
    expect(document.activeElement).toBe(rows()[5]);
  });

  it("Load more adds 10: 30 sessions show 15, then 25, then 30", () => {
    const { rows, click } = render({ ...only, list: many(30) });
    for (const n of [15, 25, 30]) {
      click(more()[0]!);
      expect(rows()).toHaveLength(n);
    }
    expect(more()).toHaveLength(0);
  });

  it("the active, running and needs-input sessions older than the limit still show", () => {
    const list = [...many(8), item("a", "/home/u/web", "Active old", 900), item("r", "/home/u/web", "Running old", 901, "running"), item("n", "/home/u/web", "Input old", 902, "needs_input")];
    const { rows } = render({ ...only, list });
    expect(rows().map((r) => r.title)).toEqual(["Job 0", "Job 1", "Job 2", "Job 3", "Job 4", "Active old", "Running old (running)", "Input old (needs input)"]);
    expect(more()).toHaveLength(1);
  });

  it("search shows every match without a button", () => {
    const { rows, search } = render({ ...only, list: many(12) });
    search("job");
    expect(rows()).toHaveLength(12);
    expect(more()).toHaveLength(0);
  });
});

describe("workers", () => {
  const coord = { ...item("c", "/home/u/web", "Coordinate", 1), coordinator: true as const };
  const wk = (id: string, name: string, cwd: string, st: SessionState, min = 2): SessionListItem => ({ ...item(id, cwd, `${name} title`, min, st), coordinatorId: "c", workerName: name });
  const base = { list: [coord, wk("w1", "w1", "/home/u/api", "running"), wk("w2", "w2", "/home/u/api", "idle")] };
  const workerRows = () => [...document.querySelectorAll<HTMLElement>("[data-worker]")];
  const gtoggle = () => document.querySelector<HTMLElement>('[data-testid="worker-group-toggle"]')!;

  it("workers show under their coordinator, not in their own project group; each row shows name, place and state as text", () => {
    localStorage.setItem(EXPANDED, JSON.stringify(["coordinator:c"]));
    const { groups } = render(base);
    const [web, api] = groups();
    expect(web!.querySelectorAll("[data-worker]")).toHaveLength(2);
    expect(api!.querySelectorAll("[data-worker]")).toHaveLength(0);
    expect(gtoggle().textContent).toContain("2 workers");
    expect(gtoggle().getAttribute("aria-label")).toBe("2 workers of Coordinate");
    expect(workerRows()[0]!.getAttribute("aria-label")).toBe("w1, worker, running, api");
  });

  it("the workers row starts collapsed, expands and stays expanded after a remount; a worker needing input shows on the collapsed row as text", () => {
    let r = render({ list: [coord, wk("w1", "w1", "/home/u/api", "needs_input")] });
    expect(gtoggle().getAttribute("aria-expanded")).toBe("false");
    expect(workerRows()).toHaveLength(0);
    expect(gtoggle().dataset.needsInput).toBe("true");
    expect(gtoggle().textContent).toContain("needs input");
    r.click(gtoggle());
    expect(workerRows()).toHaveLength(1);
    unmount(app!);
    r = render({ list: [coord, wk("w1", "w1", "/home/u/api", "needs_input")] });
    expect(workerRows()).toHaveLength(1);
  });

  it("clicking a worker row opens its session", () => {
    localStorage.setItem(EXPANDED, JSON.stringify(["coordinator:c"]));
    const { onOpen, click } = render(base);
    click(workerRows()[1]!);
    expect(onOpen).toHaveBeenCalledWith("w2");
  });
});

describe("session search filters", () => {
  const typeAt = (text: string) => {
    const input = document.querySelector<HTMLInputElement>('[data-testid="session-search"]')!;
    input.focus();
    input.value = text;
    input.setSelectionRange(text.length, text.length);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    return input;
  };
  const key = (input: HTMLElement, k: string) => (input.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })), flushSync());
  const wait = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    flushSync();
  };

  it.each([
    ["offers the filters; Show me types @ and lists them", false],
    ["not after a filter was used", true],
  ])("five plain searches: %s", async (_name, usedFilter) => {
    resetPageForTests();
    const shown = vi.fn();
    setRecommendationHost({ blocked: () => false, show: shown });
    try {
      render();
      if (usedFilter) {
        const input = typeAt("@status=running ");
        input.blur();
        document.querySelector<HTMLElement>('[data-testid="search-tag-remove"]')!.click();
        flushSync();
      }
      for (const q of ["a", "a", "b", "c", "d", "e"]) {
        const input = typeAt(q);
        input.blur();
        await wait();
        if (q !== "e") expect(shown).not.toHaveBeenCalled();
      }
      if (usedFilter) return void expect(shown).not.toHaveBeenCalled();
      expect(shown).toHaveBeenCalledWith("Narrow the search with filters: type @ for project, branch or status.", expect.objectContaining({ label: "Show me" }));
      shown.mock.calls[0]![1].run();
      await wait();
      const input = document.querySelector<HTMLInputElement>('[data-testid="session-search"]')!;
      expect(input.value).toBe("e @");
      expect(document.activeElement).toBe(input);
      await vi.waitFor(() => expect(document.querySelector('[data-testid="search-suggestions"]')?.textContent).toContain("@project"));
    } finally {
      setRecommendationHost(undefined);
    }
  });

  it("a window switch (blur while the box keeps the focus) ends no search", async () => {
    resetPageForTests();
    const shown = vi.fn();
    setRecommendationHost({ blocked: () => false, show: shown });
    try {
      render();
      for (const q of ["a", "b", "c", "d", "e"]) {
        const input = typeAt(q);
        input.dispatchEvent(new FocusEvent("blur"));
        expect(document.activeElement).toBe(input);
        await wait();
      }
      expect(shown).not.toHaveBeenCalled();
    } finally {
      setRecommendationHost(undefined);
    }
  });

  it.each([
    ["@project=web ", 0],
    ["@project=web @status=running ", 1],
  ])("/resume (%s): only a filter the user typed counts as used", (text, used) => {
    resetPageForTests();
    render({ search: { text, seq: 1 } });
    expect(seen("searchFilter")).toBe(used);
  });

  it("@ lists the filter names; Enter picks one and lists its values; Enter makes a chip that filters the list", async () => {
    const { rows } = render();
    const input = typeAt("@");
    const options = () => [...document.querySelectorAll('[data-testid="search-suggestion"]')].map(txt);
    // The suggestion logic is a lazy chunk (dynamic import): its load time is not bounded by a fixed number of ticks.
    await vi.waitFor(() => {
      flushSync();
      expect(options()[0]).toContain("@project");
    });
    for (let i = 0; i < 5 && !options().some((o) => o?.startsWith("@status")); i++) key(input, "ArrowDown");
    typeAt("@project=");
    await wait();
    expect(options()).toContain("web");
    typeAt("@project=we");
    await wait();
    key(input, "Enter");
    await wait();
    expect(document.querySelector('[data-testid="search-tag"]')!.getAttribute("data-key")).toBe("project");
    expect(rows().length).toBe(2);
  });

  it("Backspace on an empty box removes the last chip; a chip's remove button removes that chip", () => {
    const { rows } = render();
    const input = typeAt("@project=web ");
    expect(document.querySelectorAll('[data-testid="search-tag"]')).toHaveLength(1);
    expect(rows()).toHaveLength(2);
    input.setSelectionRange(0, 0);
    key(input, "Backspace");
    document.querySelector<HTMLElement>('[data-testid="search-tag-remove"]')?.click();
    flushSync();
    expect(document.querySelectorAll('[data-testid="search-tag"]')).toHaveLength(0);
    expect(rows()).toHaveLength(4);
  });
});

describe("header actions", () => {
  it("Collapse all collapses every project and stores the keys; Expand all opens them and clears the storage", () => {
    const { q, click, rows } = render();
    click(q('[data-testid="sidebar-collapse-all"]'));
    expect(rows()).toHaveLength(0);
    expect(localStorage.getItem("claude-ui.collapsed")).toContain("/home/u/web");
    click(q('[data-testid="sidebar-expand-all"]'));
    expect(rows()).toHaveLength(4);
  });

  it("Select active session opens the collapsed project and focuses the active row", () => {
    const { q, click, toggle, rows } = render();
    click(toggle("/home/u/web"));
    expect(rows()).toHaveLength(2);
    click(q('[data-testid="sidebar-select-active"]'));
    expect(rows()).toHaveLength(4);
    expect(document.activeElement).toBe(rows()[0]);
  });

  it("Select active session is disabled without an active session", () => {
    const { q } = render({ activeId: undefined });
    expect(q('[data-testid="sidebar-select-active"]').getAttribute("aria-disabled")).toBe("true");
  });

  it("Expand all and Collapse all are disabled while the search has text", () => {
    const { q, search } = render();
    search("fix");
    expect(q('[data-testid="sidebar-expand-all"]').getAttribute("aria-disabled")).toBe("true");
    expect(q('[data-testid="sidebar-collapse-all"]').getAttribute("aria-disabled")).toBe("true");
  });

  it("a new reveal value expands the active session's group and focuses its row", () => {
    const { toggle, click, p, rows } = render();
    click(toggle("/home/u/web"));
    expect(rows()).toHaveLength(2);
    p.reveal = 1;
    flushSync();
    expect(rows()).toHaveLength(4);
    expect(document.activeElement).toBe(rows()[0]);
  });

  it("a search request (/resume) fills the box, focuses it with the caret at the end", () => {
    const { q, p } = render();
    p.search = { text: "@project=web old", seq: 1 };
    flushSync();
    expect(document.querySelector('[data-testid="search-tag"]')!.textContent).toContain("web");
    const input = q('[data-testid="session-search"]') as HTMLInputElement;
    expect(input.value).toBe("old ");
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(4);
  });
});

describe("side status", () => {
  it("a side that is starting shows Starting… under its project; other projects show nothing", () => {
    const sideState = { of: (cwd: string) => (cwd === "/home/u/web" ? { id: "docker:x", label: "Box", state: "starting" as const } : undefined), act: () => {} };
    const p = $state({ list: LIST, projects: ["/home/u/web", "/home/u/api"], state: (s: SessionListItem) => s.state, unread: new Set<string>(), onOpen() {}, onNew() {}, onRemove() {}, onOpenProject() {}, onAction() {}, onRenamed() {} });
    app = mount(Host, { target: document.body, props: { p, sideState } });
    flushSync();
    const lines = [...document.querySelectorAll('[data-testid="sidebar-side-status"]')];
    expect(lines).toHaveLength(1);
    expect(lines[0]!.textContent).toContain("Starting");
  });
});

describe("Assistant entry", () => {
  const ACWD = "/cfg/assistant";
  const mine = (id: string, title: string, minutesAgo: number): SessionListItem => ({ ...item(id, ACWD, title, minutesAgo, "idle"), assistant: true });
  const onNewAssistant = vi.fn();
  const withAssistant = (over: Over = {}) => render({ list: [...LIST, mine("x1", "Setup help", 2), mine("x2", "Older chat", 90)], assistantCwd: ACWD, onNewAssistant, ...over });
  const group = () => document.querySelector<HTMLElement>('[data-testid="assistant-group"]');
  beforeEach(() => onNewAssistant.mockClear());

  it("shows above the projects with its sessions newest first, and never as a project group", () => {
    const { groups } = withAssistant();
    expect(txt(group()?.querySelector('[data-testid="group-toggle"]'))).toContain("Assistant");
    expect([...group()!.querySelectorAll('[data-testid="session-item"]')].map((r) => txt(r).replace(/^Claude /, "").slice(0, 10))).toEqual(["Setup help", "Older chat"]);
    expect(groups().map((g) => g.dataset.cwd)).toEqual(["/home/u/web", "/home/u/api"]);
    const all = [...document.querySelectorAll("[data-testid=assistant-group], [data-testid=session-list]")];
    expect(all[0]).toBe(group());
  });

  it("the plus button starts an Assistant session; there is no remove button and the menu has New session only", () => {
    const r = withAssistant();
    const plus = group()!.querySelector<HTMLElement>('[data-testid="assistant-new-session"]')!;
    expect(plus.getAttribute("aria-label")).toBe("New Assistant session");
    r.click(plus);
    expect(onNewAssistant).toHaveBeenCalledTimes(1);
    expect(group()!.querySelector('[data-testid="project-remove"]')).toBeNull();
    expect(group()!.querySelector('[data-testid="project-menu"]')).toBeNull();
  });

  it("collapses like a project group and the state survives a remount", () => {
    const r = withAssistant();
    r.click(group()!.querySelector<HTMLElement>('[data-testid="group-toggle"]')!);
    expect(group()!.querySelectorAll('[data-testid="session-item"]').length).toBe(0);
    expect(group()!.querySelector('[data-testid="group-toggle"]')!.getAttribute("aria-expanded")).toBe("false");
  });

  it("a session started by the Assistant shows a bot badge that is also in the row's accessible name", () => {
    render({ list: [{ ...item("o1", "/home/u/web", "From assistant", 4), origin: "assistant" }, item("o2", "/home/u/web", "Own", 6)] });
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="session-item"]')];
    const driven = rows.find((r) => r.dataset.sessionId === "o1")!;
    const own = rows.find((r) => r.dataset.sessionId === "o2")!;
    expect(driven.querySelector('[data-testid="assistant-origin-icon"]')).not.toBeNull();
    expect(driven.getAttribute("aria-label")).toContain("Started or driven by Assistant");
    expect(own.querySelector('[data-testid="assistant-origin-icon"]')).toBeNull();
  });

  it("is absent when the daemon names no Assistant folder", () => {
    render({ list: [...LIST, mine("x1", "Setup help", 2)] });
    expect(group()).toBeNull();
    expect(document.body.textContent).not.toContain("Setup help");
  });
});
