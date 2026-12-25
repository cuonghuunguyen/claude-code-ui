// @module-tag user-visible
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { setLocalePref } from "./i18n.ts";
import type { SessionListItem } from "@claude-ui/protocol";
import { attentionOnly, needsAttention, classicGroup, groupKey, isWorkerKey, loadExpandedWorkers, saveExpandedWorkers, collapseKeys, loadSidebarView, revealKeys, saveSidebarView, sortGroups, byDay, groupByCwd, inProject, nestWorkers, parseSessionQuery, patchSession, resumeSearchText, projectOf, removableWorktree, externalWorktree, keepsBranch, removeWorktreeText, repoOf, timeAgo, worktreeName, displayTitle, projectIs, type MergeContext } from "./sessions.ts";
import { setLabels } from "./labels.ts";

const item = (id: string, cwd: string, lastActivity: number, title = id, archived = false): SessionListItem => ({
  id,
  cwd,
  state: "idle",
  model: "default",
  permissionMode: "default",
  effort: "default",
  permissionModes: [],
  title,
  lastActivity,
  archived,
  transcript: true,
});

describe("patchSession", () => {
  it("changes only the given session, so an archive shows at once instead of after the list refetch", () => {
    const list = [item("a", "/p/x", 2), item("b", "/p/x", 1)];
    const next = patchSession(list, "b", { archived: true });
    expect(next.map((s) => s.archived)).toEqual([false, true]);
    expect(next[0]).toBe(list[0]);
    expect(groupByCwd(next).flatMap((g) => g.sessions.map((s) => s.id))).toEqual(["a"]);
  });
});

describe("groupByCwd", () => {
  it("makes exactly one group per working directory whatever the input order, sessions newest first", () => {
    const groups = groupByCwd([item("a", "/p/x", 10), item("b", "/p/y", 40), item("c", "/p/x/", 30), item("d", "/p/y", 5), item("e", "/p/x", 20)]);
    expect(groups.map((g) => [g.cwd, g.sessions.map((s) => s.id)])).toEqual([
      ["/p/y", ["b", "d"]],
      ["/p/x", ["c", "e", "a"]],
    ]);
  });

  it("hides archived sessions; the archived filter shows only them", () => {
    const list = [item("a", "/p/x", 3), item("b", "/p/x", 2, "b", true), item("c", "/p/y", 1, "c", true)];
    const ids = (archived: boolean) => groupByCwd(list, "", undefined, archived).flatMap((g) => g.sessions.map((s) => s.id));
    expect(ids(false)).toEqual(["a"]);
    expect(ids(true)).toEqual(["b", "c"]);
  });

  it("filters by session title or project name, case-insensitive", () => {
    const list = [item("a", "/p/web", 3, "Fix login"), item("b", "/p/api", 2, "Docs"), item("c", "/p/api", 1, "Add LOGIN test")];
    const ids = (q: string) => groupByCwd(list, q).map((g) => [g.cwd, g.sessions.map((s) => s.id)]);
    expect(ids("login")).toEqual([
      ["/p/web", ["a"]],
      ["/p/api", ["c"]],
    ]);
    expect(ids(" API ")).toEqual([["/p/api", ["b", "c"]]]);
    expect(ids("p/")).toEqual([]);
    expect(ids("")).toHaveLength(2);
  });
});

describe("groupByCwd with Assistant sessions", () => {
  it("keeps an Assistant session out of every project group, with or without known projects", () => {
    const list = [item("a", "/p/x", 10), { ...item("as", "/cfg/assistant", 50), assistant: true as const }];
    expect(groupByCwd(list).map((g) => g.cwd)).toEqual(["/p/x"]);
    expect(groupByCwd(list, "", ["/p/x"]).flatMap((g) => g.sessions.map((s) => s.id))).toEqual(["a"]);
  });
});

describe("groupByCwd with projects", () => {
  it("one group per project in the daemon's order, empty projects too; sessions outside the projects are dropped", () => {
    const groups = groupByCwd([item("a", "/p/x", 30), item("b", "/p/gone", 20)], "", ["/p/new", "/p/x"]);
    expect(groups.map((g) => [g.cwd, g.sessions.map((s) => s.id)])).toEqual([
      ["/p/new", []],
      ["/p/x", ["a"]],
    ]);
  });

  it("a search keeps an empty project only when its name matches", () => {
    const groups = (q: string) => groupByCwd([item("a", "/p/x", 30, "login")], q, ["/p/new", "/p/x"]).map((g) => g.cwd);
    expect(groups("new")).toEqual(["/p/new"]);
    expect(groups("login")).toEqual(["/p/x"]);
  });
});

describe("parseSessionQuery", () => {
  it("takes @project=<name> from anywhere; quotes allow spaces; the rest is the text", () => {
    expect(parseSessionQuery("@project=foo bar")).toEqual({ tags: [{ key: "project", value: "foo" }], text: "bar" });
    expect(parseSessionQuery("bar @project=foo baz")).toEqual({ tags: [{ key: "project", value: "foo" }], text: "bar baz" });
    expect(parseSessionQuery('@project="my app" x')).toEqual({ tags: [{ key: "project", value: "my app" }], text: "x" });
    expect(parseSessionQuery("@project=foo ")).toEqual({ tags: [{ key: "project", value: "foo" }], text: "" });
    expect(parseSessionQuery("plain")).toEqual({ tags: [], text: "plain" });
  });
  it("ignores an empty value, an unknown key and a token inside a word", () => {
    expect(parseSessionQuery("@project= x")).toEqual({ tags: [], text: "@project= x" });
    expect(parseSessionQuery('@project="" x')).toEqual({ tags: [], text: '@project="" x' });
    expect(parseSessionQuery("a@project=foo")).toEqual({ tags: [], text: "a@project=foo" });
    expect(parseSessionQuery("@foo=x")).toEqual({ tags: [], text: "@foo=x" });
  });
  it("reads every filter; engine and status values become their ids", () => {
    expect(parseSessionQuery('@side="SSH: box" @branch=feat/x @engine=OpenCode @status="needs attention"').tags).toEqual([
      { key: "side", value: "SSH: box" },
      { key: "branch", value: "feat/x" },
      { key: "engine", value: "opencode" },
      { key: "status", value: "attention" },
    ]);
    expect(parseSessionQuery("@status=archived").tags).toEqual([{ key: "status", value: "archived" }]);
  });
  it("two tokens of one filter are two tags", () => {
    expect(parseSessionQuery("@project=foo @project=bar")).toEqual({ tags: [{ key: "project", value: "foo" }, { key: "project", value: "bar" }], text: "" });
  });
  it("while typing, a token at the very end stays text until whitespace follows", () => {
    expect(parseSessionQuery("@project=fo", false)).toEqual({ tags: [], text: "@project=fo" });
    expect(parseSessionQuery("@project=foo ", false).tags).toEqual([{ key: "project", value: "foo" }]);
  });
});

describe("resumeSearchText", () => {
  it("quotes a name with spaces so parseSessionQuery reads it back; text follows", () => {
    expect(resumeSearchText("foo")).toBe("@project=foo ");
    expect(resumeSearchText("my app")).toBe('@project="my app" ');
    expect(resumeSearchText("my app", "login")).toBe('@project="my app" login');
    expect(parseSessionQuery(resumeSearchText("my app", "login"))).toEqual({ tags: [{ key: "project", value: "my app" }], text: "login" });
    expect(parseSessionQuery(resumeSearchText('a"b'))).toEqual({ tags: [{ key: "project", value: 'a"b' }], text: "" });
  });
  it("falls back to plain text for a name the syntax cannot write, and gives only the text for an empty name", () => {
    expect(resumeSearchText('"odd', "x")).toBe("odd x");
    expect(parseSessionQuery(resumeSearchText('"odd')).tags).toEqual([]);
    expect(resumeSearchText('my "x" app')).toBe("my x app ");
    expect(resumeSearchText("", "login")).toBe("login");
    expect(resumeSearchText("")).toBe("");
    expect(resumeSearchText("  ", "x")).toBe("x");
  });
});

describe("groupByCwd with @project=", () => {
  const list = [item("a", "/p/foo", 30, "Fix login"), item("b", "/p/bar", 20, "Fix login"), item("c", "/p/foo-wt", 10, "Deploy"), item("d", "/p/foo", 5, "Docs"), item("e", "/p/foo", 4, "Old", true)];
  const worktrees = { "/p/foo": [{ path: "/p/foo", branch: "main", main: true }, { path: "/p/foo-wt", branch: "feat", main: false }] } as never;
  const ids = (q: string, archived = false) => groupByCwd(list, q, ["/p/foo", "/p/bar"], archived, worktrees).flatMap((g) => [...g.sessions, ...g.worktrees.flatMap((r) => r.sessions)].map((s) => s.id).sort());
  it("keeps the project's whole repository group, worktree rows included, case-insensitively", () => {
    expect(ids("@project=foo")).toEqual(["a", "c", "d"]);
    expect(ids("@project=FOO")).toEqual(["a", "c", "d"]);
  });
  it("filters the project's sessions by the rest of the query", () => {
    expect(ids("@project=foo login")).toEqual(["a"]);
    expect(ids("deploy @project=foo")).toEqual(["c"]);
  });
  it("a worktree added as its own project matches next to the main checkout; the group lists (F1)", () => {
    const rows = [{ path: "/p/foo", branch: "main", main: true }, { path: "/p/feat", branch: "feat", main: false }];
    const wt = { "/p/foo": rows, "/p/feat": rows } as never;
    const g = groupByCwd(list, "@project=feat", ["/p/foo", "/p/feat", "/p/bar"], false, wt);
    expect(g.map((x) => x.cwd)).toEqual(["/p/foo"]);
    expect(g[0]!.sessions.length + g[0]!.worktrees.flatMap((r) => r.sessions).length).toBe(2);
  });
  it("two @project= tokens keep both projects (OR)", () => {
    expect(ids("@project=foo @project=bar").sort()).toEqual(["a", "b", "c", "d"]);
  });
  it("an unknown project gives no group; archived still shows only archived", () => {
    expect(groupByCwd(list, "@project=nope", ["/p/foo", "/p/bar"], false, worktrees)).toEqual([]);
    expect(ids("@project=foo", true)).toEqual(["e"]);
  });
});

describe("groupByCwd with @side, @branch, @engine, @status", () => {
  const sess = (id: string, cwd: string, extra: Partial<SessionListItem> = {}) => ({ ...item(id, cwd, 10, id), ...extra });
  const list = [sess("a", "/p/foo", { state: "running", engine: "opencode" }), sess("b", "/p/foo", {}), sess("c", "/p/foo-wt", { state: "needs_input", engine: "opencode" }), sess("d", "/p/bar", { engine: "claude" }), sess("e", "/srv/box", {})];
  const worktrees = { "/p/foo": [{ path: "/p/foo", branch: "main", main: true }, { path: "/p/foo-wt", branch: "feat/x", main: false }], "/p/bar": [{ path: "/p/bar", branch: "dev", main: true }] } as never;
  const projects = ["/p/foo", "/p/bar", "/srv/box"];
  const filters = { sideName: (cwd: string) => (cwd === "/srv/box" ? "SSH: box" : "This machine"), stateOf: (s: SessionListItem) => s.state, attention: (s: SessionListItem) => s.id === "b" };
  const ids = (q: string, merge?: MergeContext) => groupByCwd(list, q, projects, false, worktrees, undefined, merge, filters).flatMap((g) => [...g.sessions, ...g.worktrees.flatMap((r) => r.sessions)].map((s) => s.id).sort());
  const cwds = (q: string) => groupByCwd(list, q, projects, false, worktrees, undefined, undefined, filters).map((g) => g.cwd);

  it("@side keeps a project that exists only on that Side", () => {
    expect(cwds('@side="SSH: box"')).toEqual(["/srv/box"]);
    expect(ids('@side="SSH: box"')).toEqual(["e"]);
    expect(cwds('@side="this machine"')).toEqual(["/p/foo", "/p/bar"]);
  });
  it("@side in a merged group keeps only the rows of that Side", () => {
    const KEY = "example.com/acme/app";
    const ctx: MergeContext = { origins: { "/p/foo": KEY, "/srv/box": KEY }, sideOf: (cwd) => (cwd === "/srv/box" ? "ssh:box" : "local"), sideOrder: ["local", "ssh:box"], worktrees: worktrees as never, sideLabel: filters.sideName };
    const g = groupByCwd(list, '@side="SSH: box"', projects, false, worktrees, undefined, ctx, filters);
    expect(g.map((x) => [x.cwd, x.repo ? x.worktrees.map((r) => r.project) : []])).toEqual([["/p/foo", ["/srv/box"]]]);
  });
  it("@branch keeps the sessions of that worktree, or of the main checkout's branch", () => {
    expect(ids("@branch=feat/x")).toEqual(["c"]);
    expect(ids("@branch=DEV")).toEqual(["d"]);
    expect(ids("@branch=main")).toEqual(["a", "b"]);
  });
  it("@engine keeps the sessions of that engine; an absent engine is claude", () => {
    expect(ids("@engine=opencode")).toEqual(["a", "c"]);
    expect(ids("@engine=claude")).toEqual(["b", "d", "e"]);
  });
  it("@status=running and @status=attention use the sidebar's lookups", () => {
    expect(ids("@status=running")).toEqual(["a"]);
    expect(ids("@status=attention")).toEqual(["b"]);
    expect(ids("@status=running @status=attention")).toEqual(["a", "b"]);
  });
  it("different filters AND, one filter ORs, with the text", () => {
    expect(ids("@engine=opencode @status=running")).toEqual(["a"]);
    expect(ids("@engine=opencode @branch=main")).toEqual(["a"]);
    expect(ids("@branch=feat/x @branch=dev")).toEqual(["c", "d"]);
    expect(ids("@engine=opencode c")).toEqual(["c"]);
  });
  it("a session-level tag hides empty groups and rows; a project or side tag alone keeps them", () => {
    expect(cwds("@engine=opencode")).toEqual(["/p/foo"]);
    expect(groupByCwd(list, "@engine=opencode", projects, false, worktrees, undefined, undefined, filters)[0]!.worktrees.map((r) => r.branch)).toEqual(["feat/x", "main"].sort((x, y) => (x === "main" ? -1 : y === "main" ? 1 : 0)));
    expect(cwds("@project=bar")).toEqual(["/p/bar"]);
    expect(groupByCwd([], "@project=bar", projects, false, worktrees).map((g) => g.cwd)).toEqual(["/p/bar"]);
  });
});

describe("timeAgo", () => {
  const now = 1_000_000_000;
  it("formats last activity relative to now", () => {
    expect(timeAgo(now - 10_000, now)).toBe("now");
    expect(timeAgo(now - 5 * 60_000, now)).toBe("5m");
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe("3h");
    expect(timeAgo(now - 2 * 86_400_000, now)).toBe("2d");
  });
});

it("inProject matches a session cwd with a trailing slash, like its group (Remove closes its tab)", () => {
  expect(inProject("/p/x")(item("a", "/p/x/", 1))).toBe(true);
  expect(inProject("/p/x")(item("b", "/p/xy", 1))).toBe(false);
});

describe("byDay", () => {
  const now = new Date(2026, 9, 1, 9).getTime();
  const at = (d: number, h: number) => new Date(2026, 9, d, h).getTime();
  const titles = (s: SessionListItem[]) => byDay(s, now).map((g) => [g.title, g.sessions.map((x) => x.id)]);
  it("splits newest-first sessions into Today, Yesterday and Older by calendar day, as OpenCode", () => {
    expect(titles([item("a", "/p", at(1, 0)), item("b", "/p", at(0, 23)), item("c", "/p", at(0, 1)), item("d", "/p", at(-10, 12))])).toEqual([
      ["Today", ["a"]],
      ["Yesterday", ["b", "c"]],
      ["Older", ["d"]],
    ]);
  });
  it("drops empty days and names a lone older group Recent sessions", () => {
    expect(titles([item("a", "/p", at(1, 8))])).toEqual([["Today", ["a"]]]);
    expect(titles([item("d", "/p", at(-10, 12))])).toEqual([["Recent sessions", ["d"]]]);
  });
});

describe("groupByCwd with worktrees", () => {
  const wts = [
    { path: "/r/main", branch: "main", main: true },
    { path: "/wt/zed", branch: "zed", main: false },
    { path: "/wt/abc", branch: "abc", main: false, outsideRoots: true },
  ];
  // The main checkout and one linked worktree are both added: one repository, one group.
  const worktrees = { "/r/main": wts, "/wt/zed": wts, "/p/plain": [{ path: "/p/plain", branch: "main", main: true }] };
  const list = [item("a", "/wt/zed", 30, "Zed work"), item("b", "/r/main", 20, "Main work"), item("c", "/p/plain", 10), item("d", "/wt/zed", 5)];
  const shape = (groups: ReturnType<typeof groupByCwd>) =>
    groups.map((g) => [g.cwd, g.sessions.map((s) => s.id), g.worktrees.map((r) => [r.branch, r.sessions.map((s) => s.id)])]);

  it("one group per repository named after the main checkout; rows main first then by branch, each with its sessions; a repo without linked worktrees stays flat", () => {
    const groups = groupByCwd(list, "", ["/wt/zed", "/p/plain", "/r/main"], false, worktrees);
    expect(shape(groups)).toEqual([
      ["/r/main", [], [["main", ["b"]], ["abc", []], ["zed", ["a", "d"]]]],
      ["/p/plain", ["c"], []],
    ]);
    expect(groups[0].members).toEqual(["/wt/zed", "/r/main"]);
  });

  it("a query matching a branch keeps that row and its sessions; archived shows only rows with archived sessions", () => {
    expect(shape(groupByCwd(list, "ZED", ["/r/main"], false, worktrees))).toEqual([["/r/main", [], [["zed", ["a", "d"]]]]]);
    expect(shape(groupByCwd(list, "main work", ["/r/main"], false, worktrees))).toEqual([["/r/main", [], [["main", ["b"]]]]]);
    const archived = [...list, item("e", "/wt/zed", 1, "old", true)];
    expect(shape(groupByCwd(archived, "", ["/r/main", "/p/plain"], true, worktrees))).toEqual([["/r/main", [], [["zed", ["e"]]]]]);
  });

  it("subfolder projects of one repository (no worktrees entry from the daemon) stay separate groups", () => {
    const groups = groupByCwd([item("a", "/mono/pa", 2), item("b", "/mono/pb", 1)], "", ["/mono/pa", "/mono/pb"], false, {});
    expect(shape(groups)).toEqual([
      ["/mono/pa", ["a"], []],
      ["/mono/pb", ["b"], []],
    ]);
    expect([repoOf("/mono/pa", {}), repoOf("/mono/pb", {})]).toEqual(["/mono/pa", "/mono/pb"]);
  });

  it("repoOf: the main worktree of a project, else the project", () => {
    expect([repoOf("/wt/zed", worktrees), repoOf("/x", worktrees)]).toEqual(["/r/main", "/x"]);
  });
});

describe("worktreeName and projectOf", () => {
  const worktrees = {
    "/p/a": [
      { path: "/p/a", branch: "main", main: true },
      { path: "/p/a-wt", branch: "feature-x", main: false },
      { path: "/p/a-d", branch: "abc1234", main: false },
      { path: "/p/a-nb", main: false },
    ],
  };
  it("names a linked worktree '<project> · <branch>' after the main checkout; the main checkout, a non-git cwd and an unknown path have none", () => {
    expect(worktreeName("/p/a-wt", worktrees)).toBe("a · feature-x");
    expect(worktreeName("/p/a", worktrees)).toBeUndefined();
    expect(worktreeName("/p/b", worktrees)).toBeUndefined();
    expect(worktreeName("/p/a-d", worktrees)).toBe("a · abc1234");
    expect(worktreeName("/p/a-nb", worktrees)).toBe("a · a-nb");
  });
  it("projectOf finds the added project that lists a worktree path, else returns the cwd", () => {
    expect(projectOf("/p/a-wt", worktrees)).toBe("/p/a");
    expect(projectOf("/p/a", worktrees)).toBe("/p/a");
    expect(projectOf("/p/b", worktrees)).toBe("/p/b");
  });
});

describe("workers", () => {
  const w = (id: string, coordinatorId: string, workerName: string, archived = false): SessionListItem => ({ ...item(id, "/p/api", 1, id, archived), coordinatorId, workerName });
  it("nestWorkers moves workers under a coordinator of the same view, by name; orphans and other-view workers stay on top", () => {
    const coord = { ...item("c", "/p/web", 9), coordinator: true as const };
    const items = [coord, w("wb", "c", "b"), w("wa", "c", "a"), w("orphan", "gone", "o"), w("arch", "c", "z", true)];
    const { top, workers } = nestWorkers(items, false);
    expect(workers.get("c")!.map((x) => x.id)).toEqual(["wa", "wb"]);
    expect(top.map((x) => x.id)).toEqual(["c", "orphan", "arch"]);
  });

  it("nestWorkers lists a worker's worker under the root coordinator as parent › child", () => {
    const coord = { ...item("c1", "/p/web", 9), coordinator: true as const };
    const wk1 = { ...w("w1", "c1", "fix-a"), coordinator: true as const };
    const wk2 = w("g1", "w1", "rev");
    const wk3 = w("g2", "g1", "deep");
    const { top, workers } = nestWorkers([coord, wk1, wk2, wk3], false);
    expect(workers.get("c1")!.map((x) => x.workerName)).toEqual(["fix-a", "fix-a › rev", "fix-a › rev › deep"]);
    expect(workers.has("w1")).toBe(false);
    expect(top.map((x) => x.id)).toEqual(["c1"]);
  });

  it("nestWorkers keeps a worker's workers right under it, whatever the sibling names sort like", () => {
    const coord = { ...item("c1", "/p/web", 9), coordinator: true as const };
    const a = { ...w("w1", "c1", "a"), coordinator: true as const };
    const ay = w("w2", "c1", "a ");
    const kid = w("g1", "w1", "z");
    const { workers } = nestWorkers([coord, ay, kid, a], false);
    // Compared as one string, "a " sorts between "a" and "a › z" (collation order of the separator is locale dependent).
    expect(workers.get("c1")!.map((x) => x.workerName)).toEqual(["a", "a › z", "a "]);
  });

  it("groupByCwd keeps a coordinator whose worker's name or title matches the search", () => {
    const coord = { ...item("c", "/p/web", 9, "Plan"), coordinator: true as const };
    const wk = w("w1", "c", "builder");
    const { top, workers } = nestWorkers([coord, wk], false);
    expect(groupByCwd(top, "build", ["/p/web"], false, {}, workers).flatMap((g) => g.sessions.map((s) => s.id))).toEqual(["c"]);
    expect(groupByCwd(top, "nothing", ["/p/web"], false, {}, workers).flatMap((g) => g.sessions)).toEqual([]);
  });
});

it("removeWorktreeText: counts in the CLI wording, singular and plural; a clean worktree only cleans up", () => {
  expect(removeWorktreeText({ uncommitted: 2, commits: 3, branch: "worktree-x" })).toBe("You have 2 uncommitted files and 3 commits on worktree-x. All will be lost if you remove.");
  expect(removeWorktreeText({ uncommitted: 1, commits: 0, branch: "worktree-x" })).toBe("You have 1 uncommitted file on worktree-x. All will be lost if you remove.");
  expect(removeWorktreeText({ uncommitted: 0, commits: 1, branch: "worktree-x" })).toBe("You have 1 commit on worktree-x. All will be lost if you remove.");
  expect(removeWorktreeText({ uncommitted: 0, commits: 0, branch: "worktree-x" })).toBe("Clean up the worktree directory.");
});

describe("sidebar actions (GH-152)", () => {
  const wts = [
    { path: "/r", branch: "main", main: true },
    { path: "/r/.claude/worktrees/wt", branch: "wt", main: false },
  ];
  const list = [item("c1", "/r", 9), { ...item("w1", "/r/.claude/worktrees/wt", 8), coordinatorId: "c1" }, item("s2", "/r/.claude/worktrees/wt", 7), item("p1", "/zeta", 6)];
  const view = (archived = false) => {
    const { top, workers } = nestWorkers(list, archived);
    return { groups: groupByCwd(top, "", ["/r", "/zeta"], archived, { "/r": wts }, workers), workers };
  };

  it("collapseKeys: every project group, worktree row and worker group", () => {
    const { groups, workers } = view();
    expect(collapseKeys(groups, workers, false)).toEqual(["/r", "worktree:/r", "worktree:/r/.claude/worktrees/wt", "/zeta", "coordinator:c1"]);
    expect(collapseKeys(groups, workers, true).at(-1)).toBe("archived:coordinator:c1");
  });

  it("isWorkerKey tells worker group keys from project and worktree keys; expanded workers persist apart from the collapsed set", () => {
    expect(["coordinator:c1", "archived:coordinator:c1"].map(isWorkerKey)).toEqual([true, true]);
    expect(["/r", "worktree:/r", "/home/coordinator:x"].map(isWorkerKey)).toEqual([false, false, false]);
    expect(loadExpandedWorkers().size).toBe(0);
    saveExpandedWorkers(new Set(["coordinator:c1"]));
    expect([...loadExpandedWorkers()]).toEqual(["coordinator:c1"]);
    expect(localStorage.getItem("claude-ui.collapsed")).toBeNull();
    localStorage.setItem("claude-ui.expandedWorkers", "{bad");
    expect(loadExpandedWorkers().size).toBe(0);
    localStorage.clear();
  });

  it("revealKeys: the keys that hide a session, undefined for an unknown one", () => {
    const { groups, workers } = view();
    expect(revealKeys("p1", groups, workers, false)).toEqual(["/zeta"]);
    expect(revealKeys("s2", groups, workers, false)).toEqual(["/r", "worktree:/r/.claude/worktrees/wt"]);
    expect(revealKeys("c1", groups, workers, false)).toEqual(["/r", "worktree:/r"]);
    expect(revealKeys("w1", groups, workers, false)).toEqual(["/r", "worktree:/r", "coordinator:c1"]);
    expect(revealKeys("nope", groups, workers, false)).toBeUndefined();
  });

  it("sortGroups: recent keeps the order, name sorts case-insensitively without touching the input", () => {
    const g = (cwd: string) => ({ cwd, members: [cwd], sessions: [], worktrees: [] });
    const groups = [g("/b/zed"), g("/a/Beta"), g("/c/alpha")];
    expect(sortGroups(groups, "recent")).toBe(groups);
    expect(sortGroups(groups, "name").map((x) => x.cwd)).toEqual(["/c/alpha", "/a/Beta", "/b/zed"]);
    expect(groups[0]!.cwd).toBe("/b/zed");
  });

  it("attentionOnly: keeps sessions that hold or have a worker that holds, drops the rest and the worktree rows with none, keeps every project, counts what it hides", () => {
    const { groups, workers } = view();
    const out = attentionOnly(groups, workers, (s) => s.id === "w1");
    expect(out.groups.flatMap((g) => [...g.sessions, ...g.worktrees.flatMap((r) => r.sessions)]).map((s) => s.id)).toEqual(["c1"]);
    // /zeta has nothing active: listed, empty. s2 (idle, in the worktree row) is the one idle session of /r; the row of w1's worktree is gone.
    expect(out.groups.map((g) => g.cwd)).toEqual(["/r", "/zeta"]);
    expect(out.groups[1]!.sessions).toEqual([]);
    // The wt row (only s2, idle) is gone; the main row keeps c1.
    expect(out.groups[0]!.worktrees.map((r) => r.path)).toEqual(["/r"]);
    expect(out.groups[0]!.hidden).toBe(1);
    expect(out.hiddenTotal).toBe(2);
  });

  describe("needsAttention predicate", () => {
    const item = (id: string) => ({ id }) as SessionListItem;
    it.each([
      ["running", "running", false, true],
      ["needs input", "needs_input", false, true],
      ["unread idle", "idle", true, true],
      ["unread error", "error", true, true],
      ["the open one", "idle", false, true],
      ["seen idle", "idle", false, false],
      ["seen error", "error", false, false],
      ["seen closed", "closed", false, false],
    ] as const)("%s", (name, st, unread, want) => {
      const open = name === "the open one" ? "x" : "other";
      expect(needsAttention(item("x"), { activeId: open, state: () => st, unread: new Set(unread ? ["x"] : []) })).toBe(want);
    });
  });

  describe("sidebar view settings", () => {
    afterEach(() => localStorage.clear());
    const def = { alwaysSelect: false, dayHeaders: true, layout: "default", merge: true, needsAttention: false, sort: "recent" };
    it("defaults when missing, corrupt or of the wrong type", () => {
      expect(loadSidebarView()).toEqual(def);
      localStorage.setItem("claude-ui.sidebarView", "{nope");
      expect(loadSidebarView()).toEqual(def);
      localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ alwaysSelect: "yes", dayHeaders: 0, sort: 3, layout: "wide" }));
      expect(loadSidebarView()).toEqual(def);
      localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ sort: "name" }));
      expect(loadSidebarView().layout).toBe("default");
    });
    it("a view saved before merging existed merges; an explicit off stays off", () => {
      localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ sort: "name", layout: "classic" }));
      expect(loadSidebarView().merge).toBe(true);
      localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ merge: false }));
      expect(loadSidebarView().merge).toBe(false);
    });
    it("a view saved as onlyActive loads as needsAttention; the new key wins", () => {
      localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ onlyActive: true }));
      expect(loadSidebarView().needsAttention).toBe(true);
      localStorage.setItem("claude-ui.sidebarView", JSON.stringify({ onlyActive: true, needsAttention: false }));
      expect(loadSidebarView().needsAttention).toBe(false);
    });
    it("round-trips", () => {
      const v = { alwaysSelect: true, dayHeaders: false, layout: "classic" as const, merge: false, needsAttention: true, sort: "name" as const };
      saveSidebarView(v);
      expect(loadSidebarView()).toEqual(v);
    });
  });
});

describe("merging the projects of one repository (mergeRepositories)", () => {
  const KEY = "example.com/acme/app";
  const mainWts = [
    { path: "/Users/me/app", branch: "main", main: true },
    { path: "/Users/me/app/.claude/worktrees/feat", branch: "feat", main: false },
  ];
  const worktrees = {
    "/Users/me/app": mainWts,
    "/Users/me/app-2": [{ path: "/Users/me/app-2", branch: "main", main: true }],
    "/home/me/app": [{ path: "/home/me/app", branch: "main", main: true }],
    "/srv/app": [{ path: "/srv/app", branch: "release", main: true }],
    "/p/other": [{ path: "/p/other", branch: "main", main: true }],
  };
  const sideIds: Record<string, string> = { "/home/me/app": "wsl:Ubuntu", "/srv/app": "ssh:dev" };
  const labels: Record<string, string> = { "wsl:Ubuntu": "WSL: Ubuntu", "ssh:dev": "SSH: dev" };
  const ctx: MergeContext = {
    origins: { "/Users/me/app": KEY, "/Users/me/app-2": KEY, "/home/me/app": KEY, "/srv/app": KEY },
    sideOf: (cwd) => sideIds[cwd] ?? "local",
    sideOrder: ["local", "wsl:Ubuntu", "ssh:dev"],
    worktrees,
    sideLabel: (cwd) => (sideIds[cwd] ? labels[sideIds[cwd]!] : "macOS"),
  };
  // The first listed project of the repository is the WSL one: the merged group takes its place, the primary is still the local clone.
  const projects = ["/p/other", "/home/me/app", "/Users/me/app-2", "/srv/app", "/Users/me/app"];
  const list = [
    item("m", "/Users/me/app", 50, "Fix search"),
    item("f", "/Users/me/app/.claude/worktrees/feat", 40, "Feature work"),
    item("c2", "/Users/me/app-2", 30, "Second clone"),
    item("w", "/home/me/app", 20, "Linux run"),
    item("s", "/srv/app", 10, "Release"),
    item("o", "/p/other", 5, "Other"),
  ];
  const group = (query = "", archived = false, c: MergeContext | null = ctx) => groupByCwd(list, query, projects, archived, worktrees, undefined, c ?? undefined);
  const rows = (g: ReturnType<typeof group>[number]) => g.worktrees.map((r) => [r.side, r.branch, r.clone, r.project, r.sessions.map((s) => s.id)]);

  it("one group at the place of its first project, named after the primary (local, shortest path); rows this machine first, then Sides in order, main checkouts before linked worktrees", () => {
    const groups = group();
    expect(groups.map((g) => g.cwd)).toEqual(["/p/other", "/Users/me/app"]);
    const g = groups[1]!;
    expect(g).toMatchObject({ repo: KEY, sides: ["local", "wsl:Ubuntu", "ssh:dev"], sessions: [] });
    expect([...g.members].sort()).toEqual(["/Users/me/app", "/Users/me/app-2", "/home/me/app", "/srv/app"].sort());
    expect(rows(g)).toEqual([
      ["local", "main", undefined, "/Users/me/app", ["m"]],
      ["local", "main", "app-2", "/Users/me/app-2", ["c2"]],
      ["wsl:Ubuntu", "main", undefined, "/home/me/app", ["w"]],
      ["ssh:dev", "release", undefined, "/srv/app", ["s"]],
      ["local", "feat", undefined, "/Users/me/app", ["f"]],
    ]);
    expect(groupKey(g)).toBe(`repo:${KEY}`);
  });

  it("a project without origin, an origin held by one project, and an older Side without origins stay as they are", () => {
    const only = group("", false, { ...ctx, origins: { "/Users/me/app": KEY, "/p/other": "example.com/acme/other" } });
    expect(only.map((g) => [g.cwd, g.repo])).toEqual([["/p/other", undefined], ["/home/me/app", undefined], ["/Users/me/app-2", undefined], ["/srv/app", undefined], ["/Users/me/app", undefined]]);
    expect(only.find((g) => g.cwd === "/Users/me/app")!.worktrees.map((r) => r.side)).toEqual([undefined, undefined]);
    // The three other projects have no key (an older Side sends no origins): they do not merge with the one that has.
    const older = group("", false, { ...ctx, origins: { "/Users/me/app": KEY, "/Users/me/app-2": KEY } });
    expect(older.map((g) => g.cwd)).toEqual(["/p/other", "/home/me/app", "/Users/me/app", "/srv/app"]);
    expect(older[2]!.members.sort()).toEqual(["/Users/me/app", "/Users/me/app-2"]);
  });

  it("no known projects: nothing merges (merging needs the project list)", () => {
    expect(groupByCwd(list, "", undefined, false, worktrees, undefined, ctx).every((g) => !g.repo)).toBe(true);
  });

  it("with no local clone the primary is on the first Side in order", () => {
    const g = groupByCwd(list.filter((s) => s.cwd !== "/Users/me/app" && !s.cwd.startsWith("/Users/me")), "", ["/srv/app", "/home/me/app"], false, worktrees, undefined, ctx)[0]!;
    expect([g.cwd, g.sides]).toEqual(["/home/me/app", ["wsl:Ubuntu", "ssh:dev"]]);
  });

  it("@project=<name> of any project keeps the whole merged group; another name drops it", () => {
    expect(group("@project=app-2").map((g) => [g.cwd, g.worktrees.length])).toEqual([["/Users/me/app", 5]]);
    expect(group("@project=other").map((g) => g.cwd)).toEqual(["/p/other"]);
  });

  it("a text keeps the matching sessions' rows; the Side's label also finds that Side's row, in a repository with several projects", () => {
    expect(group("release").map((g) => rows(g))).toEqual([[["ssh:dev", "release", undefined, "/srv/app", ["s"]]]]);
    expect(group("wsl").map((g) => rows(g))).toEqual([[["wsl:Ubuntu", "main", undefined, "/home/me/app", ["w"]]]]);
    // A Side's label means nothing for a repository held by one project.
    expect(group("wsl", false, { ...ctx, origins: { "/home/me/app": KEY } }).map((g) => g.cwd)).toEqual([]);
  });

  it("archived shows only the rows with archived sessions", () => {
    const archived = [...list, item("old", "/srv/app", 1, "old", true)];
    const g = groupByCwd(archived, "", projects, true, worktrees, undefined, ctx);
    expect(g.map((x) => rows(x))).toEqual([[["ssh:dev", "release", undefined, "/srv/app", ["old"]]]]);
  });

  it("sort by name uses the primary's name; collapse and reveal keys use the repository key and the rows' keys", () => {
    const groups = group();
    expect(sortGroups(groups, "name").map((g) => g.cwd)).toEqual(["/Users/me/app", "/p/other"]);
    expect(collapseKeys(groups, new Map(), false)).toEqual([
      "/p/other",
      `repo:${KEY}`,
      "worktree:/Users/me/app",
      "worktree:/Users/me/app-2",
      "worktree:/home/me/app",
      "worktree:/srv/app",
      "worktree:/Users/me/app/.claude/worktrees/feat",
    ]);
    expect(revealKeys("s", groups, new Map(), false)).toEqual([`repo:${KEY}`, "worktree:/srv/app"]);
    expect(revealKeys("o", groups, new Map(), false)).toEqual(["/p/other"]);
  });

  it("Needs attention keeps the rows with a session that needs attention and counts the hidden ones of the merged group", () => {
    const { groups: kept, hiddenTotal } = attentionOnly(group(), new Map(), (x) => x.id === "w");
    // /p/other has nothing to look at: still listed, with no rows.
    expect(kept.map((g) => rows(g))).toEqual([[], [["wsl:Ubuntu", "main", undefined, "/home/me/app", ["w"]]]]);
    expect(hiddenTotal).toBe(5);
  });

  it("classic: the flat list names the branch of a linked worktree and the clone folder, and gives the project of a session not on this machine (its Side badge)", () => {
    const c = classicGroup(group()[1]!);
    expect(c.group.sessions.map((x) => x.id)).toEqual(["m", "f", "c2", "w", "s"]);
    expect([...c.branch]).toEqual([["c2", "app-2"], ["f", "feat"]]);
    expect([...c.side]).toEqual([["w", "/home/me/app"], ["s", "/srv/app"]]);
    // Today's rule without merging: the branch of linked rows only.
    expect([...classicGroup(group("", false, null).find((g) => g.cwd === "/Users/me/app")!).branch]).toEqual([["f", "feat"]]);
  });
});

it("removableWorktree: any linked worktree inside the roots, not main, outside the roots or locked", () => {
  const main = { path: "/r", main: true };
  const list = [main];
  expect(removableWorktree(list, { path: "/r/.claude/worktrees/a", main: false })).toBe(true);
  expect(removableWorktree(list, { path: "/x/hand", main: false })).toBe(true);
  expect(removableWorktree(list, main)).toBe(false);
  expect(removableWorktree(list, { path: "/far", main: false, outsideRoots: true })).toBe(false);
  expect(removableWorktree(list, { path: "/l", main: false, locked: true })).toBe(false);
  expect(removableWorktree([], { path: "/x", main: false })).toBe(false);
});

it("externalWorktree: false only directly under <main>/.claude/worktrees", () => {
  const list = [{ path: "/r", main: true }];
  expect(externalWorktree(list, { path: "/r/.claude/worktrees/a", main: false })).toBe(false);
  expect(externalWorktree(list, { path: "/r/.claude/worktrees/a/b", main: false })).toBe(true);
  expect(externalWorktree(list, { path: "/r/.claude/other", main: false })).toBe(true);
  expect(externalWorktree(list, { path: "/r/.claude/worktrees-x/y", main: false })).toBe(true);
  expect(externalWorktree(list, { path: "/r", main: true })).toBe(false);
  const win = [{ path: "C:\\r\\", main: true }];
  expect(externalWorktree(win, { path: "C:\\r\\.claude\\worktrees\\a", main: false })).toBe(false);
  expect(externalWorktree(win, { path: "D:\\wt\\a", main: false })).toBe(true);
});

it("removeWorktreeText says the changes are already in the base for a squash or rebase merged worktree", () => {
  expect(removeWorktreeText({ uncommitted: 0, commits: 2, branch: "worktree-x", mergedInto: "origin/main" })).toBe("Its changes are already in origin/main (squash/rebase merged).");
  expect(removeWorktreeText({ uncommitted: 0, commits: 2, branch: "feat", mergedInto: "origin/main" }, { keepsBranch: true })).toBe("Its changes are already in origin/main (squash/rebase merged). Branch feat stays.");
});

it("removeWorktreeText adds 'Branch <b> stays.' for a kept branch; keepsBranch tells kept from worktree-* and detached", () => {
  expect(removeWorktreeText({ uncommitted: 0, commits: 0, branch: "feat" }, { keepsBranch: true })).toBe("Clean up the worktree directory. Branch feat stays.");
  expect(removeWorktreeText({ uncommitted: 1, commits: 0, branch: "feat" }, { keepsBranch: true })).toBe("You have 1 uncommitted file on feat. All will be lost if you remove. Branch feat stays.");
  const l = [{ path: "/a", branch: "feat", main: false }, { path: "/b", branch: "worktree-b", main: false }, { path: "/c", branch: "abc1234", main: false, detached: true as const }];
  expect([keepsBranch(l, "/a"), keepsBranch(l, "/b"), keepsBranch(l, "/c"), keepsBranch(undefined, "/a")]).toEqual([true, false, false, false]);
  // A Created branch (GH-447) of any name goes with its worktree.
  expect(keepsBranch(l, "/a", { createdBranch: true })).toBe(false);
});

it("keepsBranch: a detached row and a worktree-* branch with createdBranch false", { tags: ["regression"] }, () => {
  const l = [{ path: "/d", branch: "abc1234", main: false, detached: true as const }, { path: "/w", branch: "worktree-x", main: false }];
  expect(keepsBranch(l, "/d", {})).toBe(false);
  expect(keepsBranch(l, "/w", {})).toBe(true);
  expect(keepsBranch(l, "/w")).toBe(false);
});

describe("displayTitle", () => {
  afterEach(() => setLocalePref("system"));
  it("shows the daemon placeholder titles in the app language, any other title as is", async () => {
    setLocalePref("en");
    expect([displayTitle("New session"), displayTitle("Untitled"), displayTitle("Fix login"), displayTitle("")]).toEqual(["New session", "Untitled", "Fix login", ""]);
    await setLocalePref("vi");
    expect([displayTitle("New session"), displayTitle("Untitled"), displayTitle("Fix login")]).toEqual(["Phiên mới", "Chưa đặt tên", "Fix login"]);
  });
});

describe("custom project name (GH-515)", () => {
  afterEach(() => setLabels(undefined));
  it("search and @project= find a project by its custom name and by its folder name", () => {
    setLabels({ projects: { "/w/app": { name: "Shop" } }, sides: {} });
    const list = [item("a", "/w/app", 1, "one"), item("b", "/w/other", 2, "two")];
    for (const q of ["shop", "app"]) expect(groupByCwd(list, q).flatMap((g) => g.sessions.map((s) => s.id))).toEqual(["a"]);
    expect(groupByCwd(list, "@project=Shop").flatMap((g) => g.sessions.map((s) => s.id))).toEqual(["a"]);
    expect(groupByCwd(list, "@project=app").flatMap((g) => g.sessions.map((s) => s.id))).toEqual(["a"]);
    expect(projectIs("/w/app", "SHOP")).toBe(true);
    expect(projectIs("/w/other", "shop")).toBe(false);
  });
});
