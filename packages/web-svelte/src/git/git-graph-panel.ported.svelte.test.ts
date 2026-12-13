// @module-tag user-visible
// Ported from packages/web/src/git-graph-panel.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, collapse, createRoot, settle } from "@/lib/test-root.svelte.ts";
import type { GitBranchInfo, GitCommit, GitCommitDetail, GitCommitMenu } from "@claude-ui/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { resetPageForTests } from "@web/recommendations.ts";
import type { connect } from "@web/client.ts";
import GraphPane from "./git-graph-panel-graph-pane.svelte";
import GraphPanel from "./git-graph-panel.svelte";
import { forgetRepoChoices, getRepoChoice, setRepoChoice } from "@web/repo-choice.ts";
import type { GitRepo } from "@claude-ui/protocol";
import { forgetRemoteOps } from "@web/git-remote-ops.ts";
import { askPanel } from "@web/panel-ask.ts";
import { focusCommit } from "@web/graph-focus.ts";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
let narrowNow = false;
const setNarrow = (n: boolean) => void (narrowNow = n);
window.matchMedia = ((query: string) => ({ get matches() { return narrowNow && query.includes("48rem"); }, media: query, addEventListener() {}, removeEventListener() {} })) as never;
Element.prototype.scrollTo = function (this: Element, o?: ScrollToOptions | number) {
  this.scrollTop = typeof o === "object" ? (o.top ?? 0) : 0;
  this.dispatchEvent(new Event("scroll"));
} as never;

// The list reports a size, so the virtualizer can compute scroll offsets.
const rect = Element.prototype.getBoundingClientRect;
Element.prototype.getBoundingClientRect = function (this: Element) {
  return this.getAttribute("role") === "listbox" ? ({ width: 400, height: 500, top: 0, left: 0, right: 400, bottom: 500, x: 0, y: 0, toJSON() {} } as DOMRect) : rect.call(this);
};
// jsdom has no layout: the list is as high as its rows say and 500px of it shows.
const isList = (e: Element) => e.getAttribute("role") === "listbox";
Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get() { return isList(this) ? Number.parseFloat((this.firstElementChild as HTMLElement).style.height) : 0; } });
Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get() { return isList(this) ? 500 : 0; } });
/** The branch the fake's first page reports as HEAD (a short hash: detached, no `head`). */
let statusBranch = "main";
/** The refs stamp the fake's first page reports. */
let stampValue = "s1";
/** The fake daemon has no stamp (an older daemon): git.refs fails, the first page has no `refs`. */
let noStamp = false;
/** Number of branches the fake lists. */
let branchCount = 2;
const branchRefs = () => (branchCount === 2 ? ["refs/heads/main", "refs/remotes/origin/main"] : ["refs/heads/main", ...Array.from({ length: branchCount - 1 }, (_, i) => `refs/heads/b${i}`)]);
const hash = (i: number) => i.toString(16).padStart(40, "0");
/** A linear history of n commits, newest first (hash(n) is the tip). */
const history = (n: number): GitCommit[] =>
  Array.from({ length: n }, (_, k) => {
    const i = n - k;
    return { hash: hash(i), parents: i > 1 ? [hash(i - 1)] : [], author: "Ann", email: "a@x.test", time: 1_700_000_000 + i, subject: `commit ${i}`, refs: i === n ? ["HEAD", "refs/heads/main"] : [] };
  });
const detail = (c: GitCommit, files: GitCommitDetail["files"]): GitCommitDetail => ({ ...c, message: `${c.subject}\n\nbody text`, committer: "Ann", committerTime: c.time, files });

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => {
  mountedClient = undefined;
  statusBranch = "main";
  stampValue = "s1";
  noStamp = false;
  branchCount = 2;
  tagRemotes = {};
  tagSigning = undefined;
  rewordOff = undefined;
  rewordSigns = false;
  diffReply = async () => ({ diff: { prefix: "", base: hash(1), files: [] } });
  forgetRemoteOps();
  forgetRepoChoices();
  localStorage.removeItem("claude-ui.repoChoice");
  setNarrow(false);
  return act(() => root.render(null));
});
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

type Req = { type: string; cwd?: string; skip?: number; hash?: string; path?: string; text?: string; ref?: string };
let fetchReply: () => Promise<unknown> = async () => ({ remote: { output: "", refs: null } });
const MAIN_ARGV = "refs/heads/main:refs/heads/main";
const infoMain = (o: Partial<GitBranchInfo> = {}): GitBranchInfo => ({
  ref: "refs/heads/main", local: hash(3), checkedOut: "here", remote: "origin", remoteRef: "refs/heads/main", tracking: "refs/remotes/origin/main", trackingHash: hash(2), upstreamHash: hash(2), upstream: "origin/main", ahead: 1, behind: 1,
  push: ["push", "origin", MAIN_ARGV], forcePush: ["push", `--force-with-lease=refs/heads/main:${hash(2)}`, "origin", MAIN_ARGV], pull: ["pull", "--no-rebase", "--ff-only", "origin", "refs/heads/main"],
  headRef: "refs/heads/dev", headHash: hash(1), merge: ["merge", "--no-edit", "main"], rebase: ["rebase", "refs/heads/main"], ...o,
});
let branchInfo: (ref: string) => GitBranchInfo = () => infoMain();
/** Edit Commit Message availability of the fake: HEAD (hash(3)) amends, older commits rebase; `rewordOff`: unavailable with that reason; `rewordSigns`: commit.gpgSign. */
let rewordOff: string | undefined;
let rewordSigns = false;
const rewordMenu = (h: string): Partial<GitCommitMenu> => (rewordOff ? { why: { reword: rewordOff } } : { reword: h === hash(3) ? "amend" : "rebase", ...(rewordSigns && { signs: true }) });
/** The commit menu of the fake: HEAD is the tip (hash(3) in `withRefs`), everything is available. */
const commitMenu = (h: string, hard?: boolean): GitCommitMenu => ({
  hash: h, parents: h === hash(1) ? 0 : 1, ...(h !== hash(1) && { parent: hash(Number.parseInt(h, 16) - 1) }), ...rewordMenu(h), headRef: "refs/heads/main", headHash: hash(3), undo: ["reset", "--soft", "HEAD~1"], revert: ["revert", "--no-edit", h], cherryPick: ["cherry-pick", h],
  reset: { soft: ["reset", "--soft", h], mixed: ["reset", "--mixed", h], hard: ["reset", "--hard", "--no-recurse-submodules", h] },
  ...(hard && { lose: ["a.txt", "b.txt"], loseCount: 3, dirty: "fp1" }),
});
/** Remove Tag dialog data of the fake: the local tag, and per remote the hash it answers (absent: not on that remote; "fail": ls-remote fails). */
let tagRemotes: Record<string, string | undefined> = {};
const tagReply = (m: Req & { name?: string }) => ({ tag: { name: m.name!, hash: hash(2), commit: hash(2), annotated: false, remotes: Object.keys(tagRemotes) } });
const tagRemoteReply = async (m: Req & { name?: string; remote?: string }) => {
  if (tagRemotes[m.remote!] === "fail") throw Object.assign(new Error("fatal: could not read\nsecond line"), { code: "git_failed" });
  return { remoteTag: { remote: m.remote!, ...(tagRemotes[m.remote!] && { hash: tagRemotes[m.remote!] }) } };
};
/** New Tag signing config of the fake (`git.tagSigning`); absent: the daemon has no answer. */
let tagSigning: { gpgSign: boolean; format: string; key?: string } | undefined;
/** The fake's `git.diff` (Compare with Local) answer. */
let diffReply: (m: Req) => Promise<unknown> = async () => ({ diff: { prefix: "", base: hash(1), files: [] } });
let writeReply: () => Promise<unknown> = async () => ({ remote: { output: "", refs: "s2" } });
function fake(all: GitCommit[], files: GitCommitDetail["files"] = [], page = 200, nogit = false) {
  const sent: Req[] = [];
  const request = vi.fn(async (m: Req) => {
    sent.push(m);
    if (m.type === "git.log") {
      const skip = m.skip ?? 0;
      const slice = all.slice(skip, skip + page);
      return { log: nogit ? null : { commits: slice, more: skip + page < all.length, ...(skip === 0 && { branches: branchRefs(), ...(!noStamp && { refs: stampValue }), ...(branchRefs().includes(`refs/heads/${statusBranch}`) ? { head: `refs/heads/${statusBranch}` } : {}) }) } };
    }
    if (m.type === "git.fetch") return fetchReply();
    if (m.type === "git.branch") return { branch: branchInfo(m.ref!) };
    if (m.type === "git.push" || m.type === "git.pull" || m.type === "git.merge" || m.type === "git.rebase" || m.type === "git.revert" || m.type === "git.undoCommit" || m.type === "git.cherryPick" || m.type === "git.checkout" || m.type === "git.branchCreate" || m.type === "git.reset") return writeReply();
    if (m.type === "git.tagCreate" || m.type === "git.tagDelete") return writeReply();
    if (m.type === "git.tagSigning") return { signing: tagSigning ?? null };
    if (m.type === "git.tagCancel" || m.type === "git.rewordCancel") return {};
    if (m.type === "git.reword") return writeReply();
    if (m.type === "git.diff") return diffReply(m);
    if (m.type === "git.tag") return tagReply(m);
    if (m.type === "git.tagRemote") return tagRemoteReply(m);
    if (m.type === "git.commitMenu") return { commitMenu: commitMenu(m.hash!, (m as { hard?: boolean }).hard) };
    if (m.type === "git.refs") return { refs: noStamp ? null : stampValue };
    if (m.type === "git.status") return { status: { branch: statusBranch, added: 0, removed: 0 } };
    if (m.type === "git.commit") return { commit: detail(all.find((c) => c.hash === m.hash)!, files) };
    return { content: `${m.hash}:${m.path}` };
  });
  return Object.assign({ request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>, { sent });
}
// A getter prop: a later mount of the same client only changes `hidden` (a parent passes props one by one), the other props stay untouched.
let hiddenNow = $state(false);
let mountedClient: unknown;
const mount = async (c: ReturnType<typeof fake>, hidden = false) => {
  hiddenNow = hidden;
  if (mountedClient !== c) {
    mountedClient = c;
    root.render(GraphPanel, { client: c, cwd: "/p", get hidden() { return hiddenNow; } });
  }
  await settle();
  await flush();
};
const rowEls = () => el.querySelectorAll("[data-testid=commit-row]");
const list = () => el.querySelector<HTMLElement>("[data-testid=commit-list]")!;

it("renders 1000 commits virtualized: under 60 row elements", async () => {
  await mount(fake(history(1000), [], 1000));
  expect(rowEls().length).toBeGreaterThan(0);
  expect(rowEls().length).toBeLessThan(60);
});

it("loads the next page when scrolled near the end", async () => {
  const c = fake(history(500), [], 200);
  await mount(c);
  expect(c.sent.filter((m) => m.type === "git.log").map((m) => m.skip)).toEqual([0]);
  await act(async () => {
    list().scrollTop = 200 * 28;
    list().dispatchEvent(new Event("scroll"));
  });
  await flush();
  expect(c.sent.filter((m) => m.type === "git.log").map((m) => m.skip)).toContain(200);
});

it("up and down select commits and set aria-activedescendant", async () => {
  await mount(fake(history(10)));
  const key = (k: string) => act(async () => void list().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
  await key("ArrowDown");
  expect(list().getAttribute("aria-activedescendant")).toBe(`commit-${hash(10)}`);
  await key("ArrowDown");
  expect(list().getAttribute("aria-activedescendant")).toBe(`commit-${hash(9)}`);
  await key("ArrowUp");
  expect(list().getAttribute("aria-activedescendant")).toBe(`commit-${hash(10)}`);
  await key("End");
  expect(list().getAttribute("aria-activedescendant")).toBe(`commit-${hash(1)}`);
});

const FILES: GitCommitDetail["files"] = [
  { status: "A", path: "new.ts", added: 3, removed: 0 },
  { status: "D", path: "gone.ts", added: 0, removed: 2 },
  { status: "M", path: "src/m.ts", added: 1, removed: 1 },
  { status: "R", oldPath: "old.ts", path: "moved.ts", added: 0, removed: 0 },
];
const select = async (i: number) => {
  rowEls()[i]!.dispatchEvent(new MouseEvent("click", { bubbles: true })); await settle();
  await flush();
};
const fileBtn = (i: number) => el.querySelectorAll<HTMLElement>("[data-testid=commit-file]")[i]!;

it("selecting a commit shows its message, parents and files with A/D/M/R and +N -N", async () => {
  await mount(fake(history(5), FILES));
  await select(0);
  const d = el.querySelector("[data-testid=commit-details]")!;
  expect(d.textContent).toContain("commit 5");
  expect(d.textContent).toContain("body text");
  expect(d.textContent).toContain(hash(5));
  expect(d.textContent).toContain(hash(4).slice(0, 7));
  expect(d.textContent).toContain("4 files changed");
  expect([...d.querySelectorAll("[data-testid=change-badge]")].map((b) => b.textContent)).toEqual(["A", "D", "M", "R"]);
  expect(fileBtn(0).textContent).toContain("+3");
  expect(fileBtn(3).textContent).toContain("old.ts → moved.ts");
});

it("clicking a file shows its diff from git.fileAt of parent and commit; an added file asks only the commit side", async () => {
  const c = fake(history(5), FILES);
  await mount(c);
  await select(0);
  fileBtn(2).click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.fileAt")).toEqual([
    { type: "git.fileAt", cwd: "/p", hash: hash(4), path: "src/m.ts" },
    { type: "git.fileAt", cwd: "/p", hash: hash(5), path: "src/m.ts" },
  ]);
  // The diff component is a lazy chunk (GH-775).
  await vi.waitFor(() => expect(el.querySelector("diffs-container")).not.toBeNull(), { timeout: 10_000 });
  el.querySelector<HTMLElement>("[data-testid=commit-back]")!.click(); await settle();
  c.sent.length = 0;
  fileBtn(0).click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.fileAt")).toEqual([{ type: "git.fileAt", cwd: "/p", hash: hash(5), path: "new.ts" }]);
});

it("an author or text filter hides the graph column; a branch filter keeps it", async () => {
  const c = fake(history(5));
  await mount(c);
  expect(el.querySelector("[data-testid=commit-graph]")).not.toBeNull();
  const type = async (testid: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(`[data-testid=${testid}]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await ((await new Promise((r) => setTimeout(r, 350)))); await settle();
  };
  await type("graph-filter-text", "five");
  expect(c.sent.at(-1)).toMatchObject({ type: "git.log", text: "five", skip: 0 });
  expect(el.querySelector("[data-testid=commit-graph]")).toBeNull();
  await type("graph-filter-text", "");
  expect(el.querySelector("[data-testid=commit-graph]")).not.toBeNull();
  await type("graph-filter-author", "ann");
  expect(el.querySelector("[data-testid=commit-graph]")).toBeNull();
});

it("a null log shows Not a git repository", async () => {
  await mount(fake([], [], 200, true));
  expect(el.textContent).toContain("Not a git repository");
});

it("a rename reads the parent side from the old path; an unchanged rename shows a notice, no diff", async () => {
  const c = fake(history(3), [{ status: "R", oldPath: "old.ts", path: "moved.ts", added: 0, removed: 0 }]);
  vi.mocked(c.request).mockImplementation(async (m: Req) => {
    c.sent.push(m);
    return m.type === "git.fileAt" ? { content: "same" } : m.type === "git.commit" ? { commit: detail(history(3)[0]!, [{ status: "R", oldPath: "old.ts", path: "moved.ts" }]) } : { log: { commits: history(3), more: false, branches: [] } };
  });
  await mount(c);
  await select(0);
  fileBtn(0).click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.fileAt").map((m) => `${m.hash === hash(3) ? "commit" : "parent"}:${m.path}`)).toEqual(["parent:old.ts", "commit:moved.ts"]);
  expect(el.querySelector("[data-testid=commit-file-diff]")!.textContent).toContain("Renamed without changes");
  expect(el.querySelector("diffs-container")).toBeNull();
});

it("a rewritten 20000-line commit file shows a large-diff notice and no Loading diff line", { tags: ["regression"], timeout: 20000 }, async () => {
  const big = (tag: string) => Array.from({ length: 20000 }, (_, i) => `${tag} ${i}\n`).join("");
  const c = fake(history(3), [{ status: "M", path: "big.txt", added: 20000, removed: 20000 }]);
  vi.mocked(c.request).mockImplementation(async (m: Req) => {
    c.sent.push(m);
    return m.type === "git.fileAt" ? { content: m.hash === hash(3) ? big("new") : big("old") } : m.type === "git.commit" ? { commit: detail(history(3)[0]!, [{ status: "M", path: "big.txt", added: 20000, removed: 20000 }]) } : { log: { commits: history(3), more: false, branches: [] } };
  });
  await mount(c);
  await select(0);
  fileBtn(0).click(); await settle();
  await flush();
  const view = el.querySelector("[data-testid=commit-file-diff]")!;
  await vi.waitFor(() => expect(view.querySelector("[data-testid=large-diff]")).not.toBeNull(), { timeout: 3000 });
  expect(view.querySelector("[data-testid=large-diff]")!.textContent).toContain("20000 added and 20000 removed");
  expect(view.textContent).not.toContain("Loading diff");
  expect(el.querySelector("diffs-container")).toBeNull();
});

it("a submodule entry in commit details reads \"Submodule <path> → <short>\" and requests no diff", async () => {
  const c = fake(history(3), [{ status: "M", path: "libs/lib", submodule: { from: hash(1), to: hash(2) } }, { status: "M", path: "src/m.ts", added: 1, removed: 1 }]);
  await mount(c);
  await select(0);
  const sub = el.querySelector<HTMLElement>("[data-testid=commit-submodule]")!;
  expect(sub.textContent).toContain(`Submodule libs/lib → ${hash(2).slice(0, 7)}`);
  expect(el.querySelector("button[data-testid=commit-submodule]")).toBeNull();
  expect(el.querySelectorAll("[data-testid=commit-file]")).toHaveLength(1);
  sub.click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.fileAt")).toEqual([]);
});

it("drops commits a later page repeats and keeps one row per commit", async () => {
  const all = history(6);
  const c = fake(all, [], 200);
  vi.mocked(c.request).mockImplementation(async (m: Req) => {
    c.sent.push(m);
    // The second page starts one commit early (history moved between pages).
    return m.skip ? { log: { commits: all.slice(3), more: false } } : { log: { commits: all.slice(0, 4), more: true, branches: [] } };
  });
  await mount(c);
  await act(async () => {
    list().scrollTop = 1;
    list().dispatchEvent(new Event("scroll"));
  });
  await flush();
  const ids = [...rowEls()].map((r) => r.id);
  expect(ids).toHaveLength(6);
  expect(new Set(ids).size).toBe(6);
});

it("a late reply to a replaced first page is ignored", async () => {
  const slow: ((v: unknown) => void)[] = [];
  const c = fake(history(3));
  vi.mocked(c.request).mockImplementation((m: Req) => {
    c.sent.push(m);
    if (m.type !== "git.log") return Promise.resolve({});
    return new Promise((r) => slow.push(() => r({ log: { commits: m.text ? history(1) : history(3), more: false, branches: [] } })));
  });
  await mount(c);
  expect(slow).toHaveLength(1);
  const input = el.querySelector<HTMLInputElement>("[data-testid=graph-filter-text]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "x");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await ((await new Promise((r) => setTimeout(r, 350)))); await settle();
  expect(slow).toHaveLength(2);
  // The newer reply first, then the stale one.
  await slow[1]!(0); await settle();
  await slow[0]!(0); await settle();
  expect(rowEls()).toHaveLength(1);
});

it("a parent link selects that commit and scrolls the list to it", async () => {
  const all = history(300);
  all[0] = { ...all[0]!, parents: [hash(299), hash(2)] };
  await mount(fake(all, [], 300));
  await select(0);
  expect(el.querySelector(`#commit-${hash(2)}`)).toBeNull();
  el.querySelectorAll<HTMLElement>("[data-testid=commit-parent]")[1]!.click(); await settle();
  await ((await new Promise((r) => setTimeout(r, 100)))); await settle();
  expect(list().getAttribute("aria-activedescendant")).toBe(`commit-${hash(2)}`);
  expect(el.querySelector(`#commit-${hash(2)}`)).not.toBeNull();
});

it("the branch filter defaults to HEAD: the trigger says so and the first git.log asks for ref HEAD", async () => {
  const c = fake(history(3));
  await mount(c);
  expect(el.querySelector("[data-testid=graph-filter-branch]")!.textContent).toContain("HEAD (main)");
  expect(c.sent.find((m) => m.type === "git.log")).toMatchObject({ ref: "HEAD", skip: 0 });
});

it("a fresh repo with no commits says No commits yet. under the default HEAD", async () => {
  await mount(fake([]));
  expect(el.textContent).toContain("No commits yet.");
});

it("the branch select has a HEAD entry (with the current branch) that asks for ref HEAD", async () => {
  const c = fake(history(3));
  await mount(c);
  const trigger = el.querySelector<HTMLElement>("[data-testid=graph-filter-branch]")!;
  trigger.click(); await settle();
  await flush();
  const items = [...document.querySelectorAll<HTMLElement>("[role=option]")].filter((o) => !o.closest("[data-testid=commit-list]"));
  expect(items.map((o) => collapse(o.textContent))).toEqual(["All branches", "HEAD (main)", "main"]);
  items[1]!.click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.log").at(-1)).toMatchObject({ ref: "HEAD", skip: 0 });
  expect(trigger.textContent).toContain("HEAD (main)");
});

it("a long ref chip name is cut by the chip width; hover (title) shows it whole", async () => {
  const all = history(4);
  all[0]!.refs = ["HEAD", "refs/heads/main", "refs/remotes/origin/main"];
  await mount(fake(all));
  const chips = [...el.querySelectorAll("[data-testid=commit-ref]")];
  expect(chips.find((c) => collapse(c.textContent) === "origin/main")!.getAttribute("title")).toBe("origin/main");
});

const optionTexts = async () => {
  el.querySelector<HTMLElement>("[data-testid=graph-filter-branch]")!.click(); await settle();
  await flush();
  return [...document.querySelectorAll<HTMLElement>("[role=option]")].filter((o) => !o.closest("[data-testid=commit-list]")).map((o) => collapse(o.textContent));
};

it("detached HEAD at a tag: a separate HEAD chip shows, the select says plain HEAD", async () => {
  statusBranch = "1a2b3c4";
  const all = history(3);
  all[0]!.refs = ["refs/tags/v1", "refs/remotes/origin/x", "HEAD"];
  await mount(fake(all));
  const chips = [...el.querySelectorAll("[data-testid=commit-ref]")].map((c) => collapse(c.textContent));
  expect(chips).toEqual(expect.arrayContaining(["v1", "origin/x", "HEAD"]));
  expect((await optionTexts()).slice(0, 2)).toEqual(["All branches", "HEAD"]);
});

it("a detached HEAD chip offers no Push or Pull, only Fetch", async () => {
  const all = history(3);
  all[0]!.refs = ["HEAD"];
  const c = fake(all);
  await mount(c);
  await menuAt([...el.querySelectorAll("[data-testid=commit-ref]")].find((x) => x.textContent === "HEAD")!);
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([]);
  expect(itemTexts()).toEqual(["New Branch…", "New Tag…"]);
});

it("the HEAD label comes from the first page's head: it follows a checkout on Refresh and needs no HEAD commit in the page; the panel sends no git.status", { tags: ["regression"] }, async () => {
  const c = fake(history(3).map((x) => ({ ...x, refs: [] })));
  await mount(c);
  expect((await optionTexts())[1]).toBe("HEAD (main)");
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
  c.sent.length = 0;
  statusBranch = "1a2b3c4";
  el.querySelector<HTMLElement>("button[aria-label=Refresh]")!.click(); await settle();
  await flush();
  expect(c.sent.some((m) => m.type === "git.status")).toBe(false);
  expect(c.sent.filter((m) => m.type === "git.log")).toEqual([expect.objectContaining({ skip: 0, fresh: true })]);
  expect((await optionTexts())[1]).toBe("HEAD");
});

it("the HEAD label keeps its branch when a filter matches nothing", async () => {
  const c = fake(history(3));
  await mount(c);
  vi.mocked(c.request).mockImplementation(async (m: Req) => ({ log: { commits: m.text ? [] : history(3), more: false, branches: ["refs/heads/main"], head: "refs/heads/main" } }));
  const input = el.querySelector<HTMLInputElement>("[data-testid=graph-filter-text]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "zzz");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await ((await new Promise((r) => setTimeout(r, 350)))); await settle();
  expect((await optionTexts())[1]).toBe("HEAD (main)");
});

const logs = (c: ReturnType<typeof fake>) => c.sent.filter((m) => m.type === "git.log");

const refsReqs = (c: ReturnType<typeof fake>) => c.sent.filter((m) => m.type === "git.refs");

it("a hidden panel keeps its list; shown again it asks git.refs, sends no git.log while refs are unchanged and one after they changed", { tags: ["regression"] }, async () => {
  const c = fake(history(3));
  await mount(c);
  expect(logs(c)).toHaveLength(1);
  await mount(c, true);
  expect(el.querySelector<HTMLElement>("[data-testid=graph-panel]")!.className).toContain("hidden");
  await mount(c, false);
  expect(rowEls().length).toBeGreaterThan(0);
  expect(refsReqs(c)).toHaveLength(1);
  expect(logs(c)).toHaveLength(1);
  await mount(c, true);
  // A commit made after the last status poll: only the fresh stamp of git.refs shows it.
  stampValue = "s2";
  await mount(c, false);
  expect(refsReqs(c)).toHaveLength(2);
  expect(logs(c)).toHaveLength(2);
  expect(logs(c)[1]).not.toHaveProperty("fresh");
  expect(rowEls().length).toBeGreaterThan(0);
});

it("a daemon without a refs stamp: the list reloads on every return", { tags: ["regression"] }, async () => {
  noStamp = true;
  const c = fake(history(3));
  await mount(c);
  await mount(c, true);
  await mount(c, false);
  expect(logs(c)).toHaveLength(2);
  // A failing git.refs (an older daemon does not know it) reloads too.
  stampValue = "s1";
  noStamp = false;
  await mount(c, true);
  vi.mocked(c.request).mockImplementationOnce(async (m: Req) => (c.sent.push(m), Promise.reject(new Error("unknown type"))));
  await mount(c, false);
  expect(logs(c)).toHaveLength(3);
});

it("details show the ref chips of the loaded commit", { tags: ["regression"] }, async () => {
  await mount(fake(history(3)));
  await select(0);
  const d = el.querySelector("[data-testid=commit-details]")!;
  expect([...d.querySelectorAll("[data-testid=commit-ref]")].map((x) => collapse(x.textContent))).toContain("main");
});

it("Fetch shows a spinner, disables itself, then reloads the graph with fresh and says so", async () => {
  const c = fake(history(3));
  await mount(c);
  let done!: (v: unknown) => void;
  fetchReply = () => new Promise((r) => (done = r));
  const btn = () => el.querySelector<HTMLButtonElement>("[data-testid=graph-fetch]")!;
  btn().click(); await settle();
  expect(btn().getAttribute("aria-disabled")).toBe("true");
  expect(btn().disabled).toBe(false);
  expect(btn().getAttribute("aria-busy")).toBe("true");
  expect(btn().querySelector(".animate-spin")).not.toBeNull();
  c.sent.length = 0;
  await done({ remote: { output: "x -> origin/x", refs: "s2" } }); await settle();
  await flush();
  expect(btn().getAttribute("aria-disabled")).not.toBe("true");
  expect(c.sent.map((m) => m.type)).toEqual(["git.log"]);
  expect(c.sent[0]).toMatchObject({ type: "git.log", skip: 0, fresh: true });
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Fetched all remotes");
  expect(el.querySelector("[data-testid=graph-remote-result] pre")!.textContent).toBe("x -> origin/x");
  expect(btn().className).toContain("max-md:size-11");
});

it("Fetch keeps focus while it runs and a second click sends nothing", async () => {
  const c = fake(history(3));
  await mount(c);
  fetchReply = () => new Promise(() => {});
  const btn = el.querySelector<HTMLButtonElement>("[data-testid=graph-fetch]")!;
  btn.focus();
  btn.click(); await settle();
  expect(document.activeElement).toBe(btn);
  expect(el.querySelector(".sr-only[role=status]")!.textContent).toBe("Fetching all remotes…");
  btn.click(); await settle();
  expect(c.sent.filter((m) => m.type === "git.fetch")).toHaveLength(1);
  fetchReply = async () => ({ remote: { output: "", refs: null } });
});

it("a failed fetch shows git's message, still reloads, and Dismiss removes it", async () => {
  const c = fake(history(3));
  await mount(c);
  fetchReply = () => Promise.reject(Object.assign(new Error("fatal: unable to access 'https://h/': Could not resolve host"), { code: "git_failed" }));
  c.sent.length = 0;
  el.querySelector<HTMLButtonElement>("[data-testid=graph-fetch]")!.click(); await settle();
  await flush();
  expect(el.querySelector("[role=alert]")!.textContent).toContain("Could not resolve host");
  expect(c.sent.at(-1)).toMatchObject({ type: "git.log", skip: 0, fresh: true });
  el.querySelector<HTMLButtonElement>("button[aria-label=Dismiss]")!.click(); await settle();
  expect(el.querySelector("[data-testid=graph-remote-result]")).toBeNull();
  fetchReply = async () => ({ remote: { output: "", refs: null } });
});

const mountNamed = async (c: ReturnType<typeof fake>, cwd: string, repoName?: string) => {
  root.render(GraphPanel, { client: c, cwd: cwd, repoName: repoName }); await settle();
  await flush();
};
const fetchBtn = () => el.querySelector<HTMLButtonElement>("[data-testid=graph-fetch]")!;
const resultText = () => el.querySelector("[data-testid=graph-remote-result] [role=status]")?.textContent?.replace(/\s+/g, " ").trim();

it("Fetch of a named repository says \"Fetched all remotes of libs/lib\"; without a name today's text", async () => {
  const c = fake(history(3));
  await mountNamed(c, "/p/libs/lib", "libs/lib");
  fetchReply = () => new Promise(() => {});
  fetchBtn().click(); await settle();
  expect(el.querySelector(".sr-only[role=status]")!.textContent).toBe("Fetching all remotes of libs/lib…");
  fetchReply = async () => ({ remote: { output: "", refs: null } });
  forgetRemoteOps();
  await mountNamed(c, "/p", undefined);
  fetchBtn().click(); await settle();
  await flush();
  expect(resultText()).toBe("Fetched all remotes");
});

it("a result line and a running fetch stay with their repository across a remount; Dismiss clears that repository only", async () => {
  const c = fake(history(3));
  let done!: (v: unknown) => void;
  fetchReply = () => new Promise((r) => (done = r));
  await mountNamed(c, "/p", "p");
  fetchBtn().click(); await settle();
  await mountNamed(c, "/p/libs/lib", "libs/lib");
  expect(fetchBtn().getAttribute("aria-busy")).not.toBe("true");
  fetchReply = async () => ({ remote: { output: "", refs: null } });
  fetchBtn().click(); await settle();
  await flush();
  expect(resultText()).toBe("Fetched all remotes of libs/lib");
  await done({ remote: { output: "", refs: null } }); await settle();
  await flush();
  expect(resultText()).toBe("Fetched all remotes of libs/lib");
  await mountNamed(c, "/p", "p");
  expect(resultText()).toBe("Fetched all remotes of p");
  expect(c.sent.filter((m) => m.type === "git.fetch" && m.cwd === "/p")).toHaveLength(1);
  el.querySelector<HTMLButtonElement>("button[aria-label=Dismiss]")!.click(); await settle();
  await mountNamed(c, "/p/libs/lib", "libs/lib");
  expect(resultText()).toBe("Fetched all remotes of libs/lib");
});

it("a finished operation reloads the mounted panel of its repository with fresh", async () => {
  const c = fake(history(3));
  await mountNamed(c, "/p", "p");
  c.sent.length = 0;
  fetchBtn().click(); await settle();
  await flush();
  expect(c.sent.at(-1)).toMatchObject({ type: "git.log", cwd: "/p", fresh: true });
});

it("Push and Pull results name the repository", async () => {
  const c = fake(withRefs());
  await mountNamed(c, "/p/libs/lib", "libs/lib");
  await menuAt(chip("refs/heads/main"));
  byId("branch-push").click(); await settle();
  byId("git-push-confirm").click(); await settle();
  await flush();
  expect(resultText()).toBe("Pushed main of libs/lib to origin");
  await menuAt(chip("refs/heads/main"));
  byId("branch-pull").click(); await settle();
  byId("git-pull-confirm").click(); await settle();
  await flush();
  expect(resultText()).toBe("Pulled main of libs/lib");
});

// ---- GraphPane: the selected repository ----
const own: GitRepo = { path: "/p", rel: "", kind: "main", branch: "main" };
const lib: GitRepo = { path: "/p/libs/lib", rel: "libs/lib", kind: "submodule", parent: "/p", branch: "a4a3b80" };
const out: GitRepo = { path: "/p/web", rel: "web", kind: "nested", parent: "/p", outsideRoots: true };
const mountPane = async (c: ReturnType<typeof fake>, list: GitRepo[], hidden = false) => {
  root.render(GraphPane, { client: c, cwd: "/p", hidden: hidden, repos: { list, projectKey: "/p" } }); await settle();
  await flush();
};
const pickRepo = (rel: string) => act(async () => setRepoChoice("/p", rel));
const selectorEl = () => el.querySelector<HTMLElement>("[data-testid=repo-selector]");

it("GraphPane: no selector for only the own repository; with 2+ the filter row starts with it", async () => {
  const c = fake(history(3));
  await mountPane(c, [own]);
  expect(selectorEl()).toBeNull();
  expect(logs(c)[0]).toMatchObject({ cwd: "/p", exact: true });
  await mountPane(c, [own, lib]);
  expect(selectorEl()).not.toBeNull();
  expect(el.querySelector("[data-testid=graph-filter-text]")!.closest("div")!.firstElementChild).toBe(selectorEl());
});

it("GraphPane: without a repository list yet it says Loading graph… and reads nothing; null (an older daemon) reads the cwd without exact", async () => {
  const c = fake(history(3));
  root.render(GraphPane, { client: c, cwd: "/p" }); await settle();
  await flush();
  expect(el.textContent).toContain("Loading graph…");
  expect(c.sent).toEqual([]);
  root.render(GraphPane, { client: c, cwd: "/p", repos: null }); await settle();
  await flush();
  expect(el.textContent).not.toContain("Loading graph…");
  expect(logs(c)[0]).toMatchObject({ cwd: "/p" });
  expect(logs(c)[0]).not.toHaveProperty("exact");
});

it("GraphPane: picking libs/lib remounts the panel for it: git.log of lib, branch filter back to HEAD", async () => {
  const c = fake(history(3));
  await mountPane(c, [own, lib]);
  expect(selectorEl()!.getAttribute("aria-label")).toBe("Repository: p, branch main");
  c.sent.length = 0;
  await pickRepo("libs/lib");
  await flush();
  expect(logs(c)[0]).toMatchObject({ cwd: "/p/libs/lib", exact: true, ref: "HEAD", skip: 0 });
  expect(selectorEl()!.getAttribute("aria-label")).toBe("Repository: lib, branch a4a3b80");
});

it("GraphPane: Fetch names the repository while the selector shows; a running fetch stays with it", async () => {
  const c = fake(history(3));
  let done!: (v: unknown) => void;
  fetchReply = () => new Promise((r) => (done = r));
  await mountPane(c, [own, lib]);
  fetchBtn().click(); await settle();
  expect(el.querySelector(".sr-only[role=status]")!.textContent).toBe("Fetching all remotes of p…");
  await pickRepo("libs/lib");
  await flush();
  expect(fetchBtn().getAttribute("aria-busy")).not.toBe("true");
  fetchReply = async () => ({ remote: { output: "", refs: null } });
  fetchBtn().click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.fetch").map((m) => m.cwd)).toEqual(["/p", "/p/libs/lib"]);
  expect(resultText()).toBe("Fetched all remotes of libs/lib");
  await done({ remote: { output: "", refs: null } }); await settle();
  await flush();
  expect(resultText()).toBe("Fetched all remotes of libs/lib");
  await pickRepo("");
  await flush();
  expect(resultText()).toBe("Fetched all remotes of p");
  await mountPane(c, [own]);
  fetchBtn().click(); await settle();
  await flush();
  expect(resultText()).toBe("Fetched all remotes");
});

it("GraphPane: a switch while the Graph is hidden sends no git.log until it shows; then git.refs of the repository", async () => {
  const c = fake(history(3));
  await mountPane(c, [own, lib]);
  await mountPane(c, [own, lib], true);
  c.sent.length = 0;
  await pickRepo("libs/lib");
  await flush();
  expect(c.sent.filter((m) => m.type === "git.log")).toEqual([]);
  await mountPane(c, [own, lib], false);
  expect(c.sent.find((m) => m.type === "git.refs")).toMatchObject({ cwd: "/p/libs/lib", exact: true });
  expect(logs(c)[0]).toMatchObject({ cwd: "/p/libs/lib", exact: true });
});

const SUBS: GitCommitDetail["files"] = [
  { status: "M", path: "libs/lib", submodule: { to: "a".repeat(40) } },
  { status: "M", path: "vendor/x", submodule: { to: "b".repeat(40) } },
  { status: "M", path: "web", submodule: { to: "c".repeat(40) } },
];
const showBtns = () => [...el.querySelectorAll<HTMLElement>("[data-testid=show-repo-graph]")];

it("GraphPane: Show graph of libs/lib on a listed submodule entry selects it; unlisted and outsideRoots entries have no button", async () => {
  const c = fake(history(3), SUBS);
  await mountPane(c, [own, lib, out]);
  await select(0);
  expect(showBtns().map((b) => b.textContent)).toEqual(["Show graph of libs/lib"]);
  expect(showBtns()[0]!.className).toContain("max-md:h-11");
  c.sent.length = 0;
  showBtns()[0]!.click(); await settle();
  await flush();
  expect(getRepoChoice("/p")).toBe("libs/lib");
  expect(logs(c)[0]).toMatchObject({ cwd: "/p/libs/lib", exact: true });
  expect(c.sent.some((m) => m.type === "git.fileAt")).toBe(false);
});

it("GraphPane: below md the selector has its own full-width line", async () => {
  setNarrow(true);
  const c = fake(history(3));
  await mountPane(c, [own, lib]);
  expect(selectorEl()!.className).toContain("h-11");
  expect(selectorEl()!.className).toContain("w-full");
});

it("GraphPane: coming back to the hidden Graph checks git.refs of the selected repository with exact", async () => {
  setRepoChoice("/p", "libs/lib");
  const c = fake(history(3));
  await mountPane(c, [own, lib]);
  await mountPane(c, [own, lib], true);
  c.sent.length = 0;
  await mountPane(c, [own, lib], false);
  expect(c.sent.find((m) => m.type === "git.refs")).toMatchObject({ cwd: "/p/libs/lib", exact: true });
  expect(logs(c)).toEqual([]);
});

// ---- Branch menu (right click, long press, Shift+F10): push, force push, pull ----
const menuAt = async (target: Element) => {
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settle();
  await flush();
};
const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
/** The branch menu items; the commit section on top has its own tests. */
const itemTexts = () => items().filter((i) => !i.dataset.testid?.startsWith("commit-")).map((i) => collapse(i.textContent));
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid=${id}]`)!;
const withRefs = (): GitCommit[] => {
  const h = history(3);
  h[1] = { ...h[1]!, refs: ["refs/remotes/origin/main", "refs/heads/feat"] };
  return h;
};
const chip = (ref: string) => el.querySelector(`[data-ref="${ref}"]`)!;
const closeMenu = () => act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
afterEach(() => {
  branchInfo = () => infoMain();
  writeReply = async () => ({ remote: { output: "", refs: "s2" } });
  document.body.querySelectorAll("[data-testid$=-dialog]").forEach((d) => d.remove());
});

it("right click on a local branch chip offers Push, Force push and Pull; a remote chip only Fetch", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(chip("refs/heads/main"));
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([{ type: "git.branch", cwd: "/p", ref: "refs/heads/main" }]);
  // The current branch ("here"): no Checkout, Merge or Rebase; no Fetch (the toolbar has it).
  expect(itemTexts()).toEqual(["Push", "Force push…", "Pull", "New branch from main…"]);
  expect(items().every((i) => !i.hasAttribute("data-disabled"))).toBe(true);
  await closeMenu();
  c.sent.length = 0;
  await menuAt(chip("refs/remotes/origin/main"));
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([]);
  expect(byId("branch-push")).toBeNull();
  expect(itemTexts()).toEqual(["Checkout as new local branch", "New branch from origin/main…"]);
  expect(byId("branch-none")).toBeNull();
});

/** A touch held on `target`: pointerdown and touchstart, then the 700 ms long press timer of the menu (bits-ui, touch pointers); no `contextmenu` event (emulated and some real long presses fire none). */
const longPress = async (target: Element) => {
  const touch = { identifier: 1, target, clientX: 5, clientY: 5 };
  await act(async () => {
    target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch", clientX: 5, clientY: 5 }));
    const ev = new Event("touchstart", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "touches", { value: [touch] });
    target.dispatchEvent(ev);
    await new Promise((r) => setTimeout(r, 750));
  });
  await flush();
};

it("a long press on a branch chip with touch (no contextmenu event) opens the full menu for that chip", async () => {
  const c = fake(withRefs());
  await mount(c);
  await longPress(chip("refs/heads/main"));
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([{ type: "git.branch", cwd: "/p", ref: "refs/heads/main" }]);
  expect(itemTexts()).toEqual(["Push", "Force push…", "Pull", "New branch from main…"]);
});

it("a long press on a row with touch opens the commit menu; on a remote chip the branch's", async () => {
  const c = fake(withRefs());
  await mount(c);
  await longPress(rowEls()[1]!);
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([]);
  expect(c.sent.filter((m) => m.type === "git.commitMenu").map((m) => m.hash)).toEqual([hash(2)]);
  await closeMenu();
  c.sent.length = 0;
  await longPress(chip("refs/remotes/origin/main"));
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([]);
  expect(itemTexts()).toEqual(["Checkout as new local branch", "New branch from origin/main…"]);
});

it("the group header keeps the branch name and the ownership note on separate lines", async () => {
  const c = fake(withRefs());
  await mount(c);
  branchInfo = () => infoMain({ checkedOut: undefined });
  await menuAt(chip("refs/heads/main"));
  const head = byId("branch-menu-head");
  expect([...head.children].map((x) => x.textContent)).toEqual(["main", "not checked out here"]);
});

it("a row right click opens its commit menu; Shift+F10 on the list the selected row's", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(rowEls()[1]!);
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([]);
  expect(c.sent.filter((m) => m.type === "git.commitMenu").map((m) => m.hash)).toEqual([hash(2)]);
  await closeMenu();
  c.sent.length = 0;
  await select(0);
  list().dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })); await settle();
  await menuAt(list());
  expect(c.sent.filter((m) => m.type === "git.commitMenu").map((m) => m.hash)).toEqual([hash(3)]);
});

it("a right click or long press on empty list space does not target the selected row", async () => {
  const c = fake(withRefs());
  await mount(c);
  await select(0);
  c.sent.length = 0;
  list().dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true })); await settle();
  await menuAt(list());
  expect(c.sent.filter((m) => m.type === "git.commitMenu")).toEqual([]);
  expect(itemTexts()).toEqual(["No local branch here"]);
  await closeMenu();
  await longPress(list());
  expect(c.sent.filter((m) => m.type === "git.commitMenu")).toEqual([]);
  expect(itemTexts()).toEqual(["No local branch here"]);
});

it("Force push asks first: the dialog shows the exact command; Cancel runs nothing; Confirm sends git.push with the lease and reloads fresh", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(chip("refs/heads/main"));
  byId("branch-force-push").click(); await settle();
  const dlg = byId("git-force-push-dialog");
  expect(dlg.textContent).toContain(`git push --force-with-lease=refs/heads/main:${hash(2)} origin ${MAIN_ARGV}`);
  expect(byId("git-command").textContent).toContain("--force-with-lease");
  expect(dlg.textContent).toContain(`${hash(2).slice(0, 7)} → ${hash(3).slice(0, 7)}: 1 commit on the remote will be lost. Refused if the remote moved since your last fetch.`);
  byId("git-force-push-cancel").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.push")).toEqual([]);
  await menuAt(chip("refs/heads/main"));
  byId("branch-force-push").click(); await settle();
  c.sent.length = 0;
  byId("git-force-push-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.push")).toEqual([{ type: "git.push", cwd: "/p", ref: "refs/heads/main", local: hash(3), argv: infoMain().forcePush, lease: hash(2), tracking: hash(2) }]);
  expect(c.sent.at(-1)).toMatchObject({ type: "git.log", skip: 0, fresh: true });
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Pushed main");
});

it("Push and Pull confirm with the exact command too; Pull sends git.pull", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(chip("refs/heads/main"));
  byId("branch-push").click(); await settle();
  expect(byId("git-command").textContent).toBe(`git push origin ${MAIN_ARGV}`);
  byId("git-push-cancel").click(); await settle();
  await flush();
  await menuAt(chip("refs/heads/main"));
  byId("branch-pull").click(); await settle();
  expect(byId("git-command").textContent).toBe("git pull --no-rebase --ff-only origin refs/heads/main");
  byId("git-pull-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.pull")).toEqual([{ type: "git.pull", cwd: "/p", ref: "refs/heads/main", local: hash(3), argv: infoMain().pull, tracking: hash(2) }]);
  expect(c.sent.filter((m) => m.type === "git.push")).toEqual([]);
  // Plain push: the plain argv, not the force one, and no lease.
  await menuAt(chip("refs/heads/main"));
  byId("branch-push").click(); await settle();
  c.sent.length = 0;
  byId("git-push-confirm").click(); await settle();
  await flush();
  const sent = c.sent.filter((m) => m.type === "git.push");
  expect(sent).toEqual([{ type: "git.push", cwd: "/p", ref: "refs/heads/main", local: hash(3), argv: infoMain().push, tracking: hash(2) }]);
  expect(sent[0]).not.toHaveProperty("lease");
  expect(JSON.stringify(sent[0])).not.toContain("force-with-lease");
});

it("Merge and Rebase name HEAD's branch, show the exact command and send the hashes the menu showed; a stop on conflicts says so", async () => {
  const c = fake(withRefs());
  await mount(c);
  branchInfo = () => infoMain({ checkedOut: undefined });
  await menuAt(chip("refs/heads/main"));
  expect(collapse(byId("branch-merge").textContent)).toBe("Merge into dev…");
  expect(collapse(byId("branch-rebase").textContent)).toBe("Rebase dev onto main…");
  byId("branch-merge").click(); await settle();
  expect(byId("git-merge-dialog").textContent).toContain("Merge main into dev?");
  expect(byId("git-command").textContent).toBe("git merge --no-edit main");
  writeReply = async () => ({ written: { output: "CONFLICT", refs: "s2", operation: { kind: "merge", conflicted: ["a.txt"] } } });
  byId("git-merge-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.merge")).toEqual([{ type: "git.merge", cwd: "/p", ref: "refs/heads/main", local: hash(3), headRef: "refs/heads/dev", headHash: hash(1), argv: infoMain().merge }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Merge of main stopped on conflicts");
  writeReply = async () => ({ written: { output: "", refs: "s3" } });
  await menuAt(chip("refs/heads/main"));
  byId("branch-rebase").click(); await settle();
  expect(byId("git-command").textContent).toBe("git rebase refs/heads/main");
  byId("git-rebase-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.rebase")).toHaveLength(1);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Rebased onto main");
});

it("Merge and Rebase are disabled with the reason git gave", async () => {
  const c = fake(withRefs());
  await mount(c);
  branchInfo = () => infoMain({ checkedOut: undefined, merge: undefined, rebase: undefined, why: { merge: "A merge is in progress", rebase: "A merge is in progress" } });
  await menuAt(chip("refs/heads/main"));
  expect(byId("branch-merge").hasAttribute("data-disabled")).toBe(true);
  expect(byId("branch-merge").textContent).toContain("A merge is in progress");
});

it("a branch not checked out here says so in the menu and the dialog; one in another worktree disables Pull with the reason", async () => {
  const c = fake(withRefs());
  await mount(c);
  branchInfo = () => infoMain({ checkedOut: undefined, pull: ["fetch", "origin", "refs/heads/main:refs/heads/main"] });
  await menuAt(chip("refs/heads/main"));
  expect(document.body.textContent).toContain("not checked out here");
  byId("branch-push").click(); await settle();
  expect(byId("git-push-dialog").textContent).toContain("Not checked out here.");
  byId("git-push-cancel").click(); await settle();
  await flush();
  branchInfo = () => infoMain({ checkedOut: "/work/wt", pull: undefined, why: { pull: "Checked out in /work/wt: pull there" } });
  await menuAt(chip("refs/heads/main"));
  expect(document.body.textContent).toContain("checked out in wt");
  expect(byId("branch-pull").hasAttribute("data-disabled")).toBe(true);
  expect(byId("branch-pull").textContent).toContain("Checked out in /work/wt: pull there");
});

it("a rejected push shows git's message and still reloads", async () => {
  const c = fake(withRefs());
  await mount(c);
  writeReply = () => Promise.reject(Object.assign(new Error("! [rejected] main -> main (non-fast-forward)"), { code: "git_failed" }));
  await menuAt(chip("refs/heads/main"));
  byId("branch-push").click(); await settle();
  c.sent.length = 0;
  byId("git-push-confirm").click(); await settle();
  await flush();
  expect(el.querySelector("[role=alert]")!.textContent).toContain("non-fast-forward");
  expect(c.sent.at(-1)).toMatchObject({ type: "git.log", fresh: true });
});

it("menu items are disabled while a remote operation runs", async () => {
  const c = fake(withRefs());
  await mount(c);
  fetchReply = () => new Promise(() => {});
  el.querySelector<HTMLButtonElement>("[data-testid=graph-fetch]")!.click(); await settle();
  await menuAt(chip("refs/heads/main"));
  expect(items().length).toBeGreaterThan(0);
  expect(items().every((i) => i.hasAttribute("data-disabled"))).toBe(true);
  fetchReply = async () => ({ remote: { output: "", refs: null } });
});

it("a click on empty list space then Shift+F10 opens the selected row's commit menu, not an empty menu", async () => {
  const c = fake(withRefs());
  await mount(c);
  await select(0);
  // The press on empty space leaves a press with no target; the key press clears it.
  list().dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true })); await settle();
  c.sent.length = 0;
  list().dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })); await settle();
  await menuAt(list());
  expect(c.sent.filter((m) => m.type === "git.commitMenu").map((m) => m.hash)).toEqual([hash(3)]);
  expect(itemTexts()).toEqual(["New Branch…", "New Tag…"]);
});

it("exact: every git request carries exact: true, and Refresh calls onRefresh", async () => {
  const c = fake(withRefs(), FILES);
  const onRefresh = vi.fn();
  root.render(GraphPanel, { client: c, cwd: "/p/api", exact: true, onRefresh: onRefresh }); await settle();
  await flush();
  await select(0);
  fileBtn(2).click(); await settle();
  await flush();
  await menuAt(chip("refs/heads/feat"));
  await closeMenu();
  byId("graph-fetch").click(); await settle();
  await flush();
  el.querySelector<HTMLElement>("button[aria-label=Refresh]")!.click(); await settle();
  await flush();
  const types = new Set(c.sent.map((m) => m.type));
  for (const t of ["git.log", "git.commit", "git.fileAt", "git.fetch", "git.branch"]) expect(types.has(t)).toBe(true);
  const refs = c.sent.filter((m) => m.type.startsWith("git.") && m.type !== "git.status");
  expect(refs.length).toBeGreaterThan(5);
  for (const m of refs) expect(m).toMatchObject({ cwd: "/p/api", exact: true });
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it("without exact no request carries it", async () => {
  const c = fake(history(3));
  await mount(c);
  expect(c.sent.some((m) => "exact" in m)).toBe(false);
});

it("the Stashes toggle shows the stash section and loads the list", async () => {
  const c = fake(history(3));
  await mount(c);
  expect(el.querySelector("[data-testid=stash-section]")).toBeNull();
  expect(c.sent.some((m) => m.type === "git.stashList")).toBe(false);
  const btn = el.querySelector<HTMLButtonElement>("[data-testid=graph-stashes]")!;
  btn.click(); await settle();
  await flush();
  expect(btn.getAttribute("aria-pressed")).toBe("true");
  expect(el.querySelector("[data-testid=stash-section]")).not.toBeNull();
  expect(c.sent.filter((m) => m.type === "git.stashList")).toHaveLength(1);
});

const localChanges = () => Promise.reject(Object.assign(new Error("error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt"), { code: "local_changes" }));

it("Checkout sends git.checkout and says so; the current branch's item is disabled with the reason", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(chip("refs/heads/main"));
  // The current branch can never be checked out, merged or rebased: those items are absent, not disabled.
  for (const id of ["branch-checkout", "branch-merge", "branch-rebase"]) expect(byId(id)).toBeNull();
  await closeMenu();
  branchInfo = () => infoMain({ checkedOut: undefined });
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await menuAt(chip("refs/heads/main"));
  byId("branch-checkout").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.checkout")).toEqual([{ type: "git.checkout", cwd: "/p", ref: "refs/heads/main" }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Checked out main");
});

it("a local_changes refusal opens the Smart checkout dialog with git's text; Confirm resends with smart and a pop conflict says so", async () => {
  const c = fake(withRefs());
  await mount(c);
  branchInfo = () => infoMain({ checkedOut: undefined });
  writeReply = localChanges;
  await menuAt(chip("refs/heads/main"));
  byId("branch-checkout").click(); await settle();
  await flush();
  expect(byId("git-smart-checkout-dialog").textContent).toContain("Local changes would be overwritten");
  expect(byId("git-smart-message").textContent).toContain("a.txt");
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")).toBeNull();
  writeReply = async () => ({ written: { output: "CONFLICT", refs: "s2", operation: { kind: "conflict", conflicted: ["a.txt"] } } });
  byId("git-smart-checkout-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.checkout")).toEqual([{ type: "git.checkout", cwd: "/p", ref: "refs/heads/main" }, { type: "git.checkout", cwd: "/p", ref: "refs/heads/main", smart: true }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("applying your changes stopped on conflicts");
});

it("a remote chip offers only Checkout as new local branch, with no git.branch request", async () => {
  const c = fake(withRefs());
  await mount(c);
  c.sent.length = 0;
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await menuAt(chip("refs/remotes/origin/main"));
  expect(itemTexts().slice(0, 1)).toEqual(["Checkout as new local branch"]);
  expect(c.sent.some((m) => m.type === "git.branch")).toBe(false);
  byId("branch-checkout-remote").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.checkout")).toEqual([{ type: "git.checkout", cwd: "/p", ref: "refs/remotes/origin/main" }]);
});

it("New branch from a row sends git.branchCreate with the row's hash and checkout on; the name is required", async () => {
  const c = fake(withRefs());
  await mount(c);
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  const row = rowEls()[1]!;
  await menuAt(row);
  expect(byId("branch-new").textContent).toBe("New Branch…");
  byId("branch-new").click(); await settle();
  expect(byId("git-new-branch-confirm").hasAttribute("disabled")).toBe(true);
  const input = byId("git-new-branch-name") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "topic");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  byId("git-new-branch-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.branchCreate")).toEqual([{ type: "git.branchCreate", cwd: "/p", name: "topic", at: hash(2), checkout: true }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Created and checked out topic");
});

it("details of a commit: a chip opens its branch's actions, the rest of the refs line the commit menu", async () => {
  const c = fake(withRefs());
  await mount(c);
  await select(1);
  const inDetails = el.querySelector("[data-testid=commit-details] [data-ref]")!;
  await menuAt(inDetails);
  expect(byId("branch-new").textContent).toBe("New branch from origin/main…");
  await closeMenu();
  await menuAt(el.querySelector("[data-testid=commit-details] [data-hash]")!);
  expect(byId("branch-new").textContent).toBe("New Branch…");
});

const rowOf = (h: string) => el.querySelector(`[data-hash="${h}"]`)!;

it("Copy Revision Number copies the full hash of the row, no daemon request", async () => {
  const c = fake(withRefs());
  await mount(c);
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  await menuAt(rowOf(hash(2)));
  const sent = c.sent.length;
  byId("commit-copy-hash").click(); await settle();
  expect(writeText).toHaveBeenCalledWith(hash(2));
  expect(c.sent.length).toBe(sent);
});

it("right click on a row offers the commit actions; Undo only on HEAD's commit; Revert sends the shown argv", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(rowOf(hash(2)));
  expect(byId("commit-menu-head").textContent).toBe(`Commit ${hash(2).slice(0, 7)}`);
  expect(byId("commit-undo")).toBeNull();
  expect(collapse(byId("commit-cherry-pick").textContent)).toBe("Cherry-Pick");
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  byId("commit-revert").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.revert")).toEqual([{ type: "git.revert", cwd: "/p", hash: hash(2), headRef: "refs/heads/main", headHash: hash(3), argv: ["revert", "--no-edit", hash(2)] }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Reverted");
  await menuAt(rowOf(hash(3)));
  expect(byId("commit-undo")).not.toBeNull();
});

it("a disabled commit action shows the reason", async () => {
  const c = fake(withRefs());
  await mount(c);
  const base = commitMenu(hash(2));
  (c.request as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (m: Req) => (m.type === "git.commitMenu" ? { commitMenu: { ...base, revert: undefined, why: { revert: "Merge commit: revert it in a terminal" } } } : {}));
  await menuAt(rowOf(hash(2)));
  expect(byId("commit-revert").hasAttribute("data-disabled")).toBe(true);
  expect(byId("commit-revert").textContent).toContain("Merge commit: revert it in a terminal");
});

it("Reset Current Branch to Here: Hard lists the files it loses and sends mode and dirty", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(rowOf(hash(2)));
  byId("commit-reset").click(); await settle();
  await flush();
  expect(byId("git-command").textContent).toBe(`git reset --mixed ${hash(2)}`);
  byId("git-reset-hard").click(); await settle();
  await flush();
  expect(c.sent.some((m) => m.type === "git.commitMenu" && (m as { hard?: boolean }).hard === true)).toBe(true);
  expect(byId("git-command").textContent).toBe(`git reset --hard --no-recurse-submodules ${hash(2)}`);
  expect(byId("git-reset-lose").textContent).toContain("a.txt");
  expect(byId("git-reset-lose").textContent).toContain("+1 more");
  expect(byId("git-reset-confirm").textContent).toBe("Reset hard");
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  byId("git-reset-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.reset")).toEqual([{ type: "git.reset", cwd: "/p", hash: hash(2), mode: "hard", headRef: "refs/heads/main", headHash: hash(3), argv: ["reset", "--hard", "--no-recurse-submodules", hash(2)], dirty: "fp1" }]);
});

it("GH-722: Reset hard shows the Local history hint once; Mixed does not", async () => {
  localStorage.clear();
  resetPageForTests();
  const c = fake(withRefs());
  await mount(c);
  await menuAt(rowOf(hash(2)));
  byId("commit-reset").click(); await settle();
  await flush();
  expect(el.querySelector("[data-testid=rec-local-history]"), "Mixed is picked first").toBeNull();
  byId("git-reset-hard").click(); await settle();
  await flush();
  expect(el.ownerDocument.querySelector("[data-testid=rec-local-history]")!.textContent).toContain("The replaced text stays in the Timeline.");
  byId("git-reset-mixed").click(); await settle();
  byId("git-reset-hard").click(); await settle();
  await flush();
  expect(el.ownerDocument.querySelector("[data-testid=rec-local-history]"), "the dialog stayed open: still shown").not.toBeNull();
  byId("git-reset-cancel").click(); await settle();
  await flush();
  localStorage.clear();
  resetPageForTests();
});

// ---- Annotate (GH-564): focusCommit ----
it("focusCommit before the pane shows: the filter gets the hash, git.log asks for it, the commit is selected; a nested repository's pane reads at GitRepo.path", async () => {
  const c = fake(history(10));
  // The Files tab sets the selector, then asks; the pane mounts hidden and has not read yet.
  setRepoChoice("/p", lib.rel);
  focusCommit(lib.path, hash(5));
  await mountPane(c, [own, lib], true);
  expect(c.sent.filter((m) => m.type === "git.log")).toEqual([]);
  root.render(GraphPane, { client: c, cwd: "/p", hidden: false, repos: { list: [own, lib], projectKey: "/p" } }); await settle();
  await ((await new Promise((r) => setTimeout(r, 450)))); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.log").at(-1)).toMatchObject({ cwd: lib.path, text: hash(5), exact: true });
  expect((el.querySelector("[data-testid=graph-filter-text]") as HTMLInputElement).value).toBe(hash(5));
  expect(el.querySelector("[data-testid=commit-list]")!.getAttribute("aria-activedescendant")).toBe(`commit-${hash(5)}`);
  // Taken once: a remount does not apply it again.
  root.render(null); await settle();
  await mountPane(c, [own, lib]);
  expect((el.querySelector("[data-testid=graph-filter-text]") as HTMLInputElement).value).toBe("");
});

// ---- Branch popup ----
/** The popup leaves the document after its exit presence (a few ms). */
const exited = () => new Promise((r) => setTimeout(r, 100));
const openPopup = async () => {
  el.querySelector<HTMLElement>("[data-testid=graph-filter-branch]")!.click(); await settle();
  await flush();
  await new Promise((r) => setTimeout(r, 50));
};
const search = () => document.querySelector<HTMLInputElement>("[data-testid=branch-popup-search]")!;
const typeQuery = async (v: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), v);
    search().dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const press = (k: string) => act(async () => void search().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
const popupRows = () => [...document.querySelectorAll<HTMLElement>("[data-testid=branch-popup-row]")].map((r) => collapse(r.textContent));

it("the commit menu has commit actions only, in order: Copy Revision Number, Cherry-Pick, Reset (red), Revert, Undo, New Branch…", async () => {
  const c = fake(withRefs());
  await mount(c);
  await menuAt(rowEls()[0]!);
  await flush();
  expect(items().map((i) => collapse(i.textContent))).toEqual(["Copy Revision Number", "Cherry-Pick", "Compare with Local", "Compare Before with Local", "Reset Current Branch to Here…", "Revert Commit", "Undo Commit", "Edit Commit Message…", "New Branch…", "New Tag…"]);
  expect(document.querySelector("[data-testid=branch-fetch]")).toBeNull();
});

it("the branch popup focuses its search box, groups All branches, HEAD, Local, and keeps Remote collapsed", async () => {
  await mount(fake(history(3)));
  await openPopup();
  expect(document.activeElement).toBe(search());
  expect(popupRows()).toEqual(["All branches", "HEAD (main)", "main", "Remote"]);
  expect(byId("branch-popup-current")).not.toBeNull();
  document.querySelector<HTMLElement>("[aria-expanded=false][role=button]")!.click(); await settle();
  expect(popupRows()).toEqual(["All branches", "HEAD (main)", "main", "Remote", "origin/main"]);
});

it("typing filters by substring (a search expands Remote) and highlights the match; Enter filters the graph", async () => {
  const c = fake(history(3));
  await mount(c);
  await openPopup();
  await typeQuery("RIG");
  expect(popupRows()).toEqual(["origin/main"]);
  expect(byId("branch-popup-match").textContent).toBe("rig");
  await press("Enter");
  await flush();
  expect(c.sent.filter((m) => m.type === "git.log").at(-1)).toMatchObject({ ref: "refs/remotes/origin/main", skip: 0 });
  await exited();
  expect(document.querySelector("[data-testid=branch-popup]")).toBeNull();
});

it("ArrowDown and Enter pick a row; Esc clears the query first, a second Esc closes the popup", async () => {
  const c = fake(history(3));
  await mount(c);
  await openPopup();
  await typeQuery("ma");
  await press("Escape");
  expect(search().value).toBe("");
  expect(byId("branch-popup")).not.toBeNull();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
  await flush();
  await new Promise((r) => setTimeout(r, 300));
  await exited();
  expect(document.querySelector("[data-testid=branch-popup]")).toBeNull();
});

it("ArrowRight opens the branch's actions (no Checkout, Merge or Rebase on the current branch), ArrowLeft closes them", async () => {
  const c = fake(withRefs());
  await mount(c);
  await openPopup();
  await press("ArrowDown");
  await press("ArrowDown");
  await press("ArrowRight");
  await flush();
  expect(c.sent.filter((m) => m.type === "git.branch")).toEqual([{ type: "git.branch", cwd: "/p", ref: "refs/heads/main" }]);
  expect([...byId("branch-popup-sub").querySelectorAll("[role=menuitem]")].map((i) => collapse(i.textContent))).toEqual(["Push", "Force push…", "Pull", "New branch from main…"]);
  byId("branch-popup-sub").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })); await settle();
  expect(document.querySelector("[data-testid=branch-popup-sub]")).toBeNull();
  expect(document.activeElement).toBe(search());
});

it("the › button of a row opens the same actions; Push there opens its dialog", async () => {
  const c = fake(withRefs());
  await mount(c);
  await openPopup();
  document.querySelector<HTMLElement>("[data-testid=branch-popup-more]")!.click(); await settle();
  await flush();
  byId("branch-push").click(); await settle();
  expect(byId("git-push-dialog")).not.toBeNull();
  await exited();
  expect(document.querySelector("[data-testid=branch-popup]")).toBeNull();
  byId("git-push-cancel").click(); await settle();
  await flush();
});

it("mouse hover on a branch row opens its actions without taking focus from the search box; hover on All branches closes them", async () => {
  await mount(fake(withRefs()));
  await openPopup();
  let moveX = 100;
  // GH-777: only a pointer move to new coordinates opens the actions; pointerenter and a synthetic move (same coordinates) come from layout under a still pointer.
  const hover = async (el: Element, pointerType = "mouse", type = "pointermove", x = ++moveX) => {
    const e = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(e, "pointerType", { value: pointerType });
    Object.defineProperty(e, "clientX", { value: x });
    Object.defineProperty(e, "clientY", { value: 5 });
    el.dispatchEvent(e); await settle();
    await flush();
  };
  const row = document.querySelector("[data-testid=branch-popup-row][data-ref='refs/heads/main']")!;
  await hover(row, "touch");
  expect(document.querySelector("[data-testid=branch-popup-sub]")).toBeNull();
  const all = [...document.querySelectorAll("[data-testid=branch-popup-row]")].find((r) => r.textContent?.includes("All branches"))!;
  await hover(all);
  await hover(row, "mouse", "pointerover", moveX);
  await hover(row, "mouse", "pointermove", moveX);
  await hover(row, "mouse", "pointermove", moveX);
  expect(document.querySelector("[data-testid=branch-popup-sub]")).toBeNull();
  await hover(row);
  expect(byId("branch-popup-sub")).not.toBeNull();
  expect(document.activeElement).toBe(search());
  await hover(all);
  expect(document.querySelector("[data-testid=branch-popup-sub]")).toBeNull();
});

it("an outside press closes the popup at once, with a query typed or the actions open", async () => {
  await mount(fake(withRefs()));
  // bits-ui settles an outside pointerdown a few ms later (its debounce), then the click.
  const outside = async () => {
    // jsdom has no layout (every rect is 0,0): bits-ui reads the press as outside only at coordinates beyond the content.
    const at = { bubbles: true, clientX: 500, clientY: 500 };
    const fire = (t: string) => document.body.dispatchEvent(t.startsWith("pointer") ? new PointerEvent(t, { ...at, pointerType: "mouse", button: 0 }) : new MouseEvent(t, at));
    fire("pointerdown");
    fire("mousedown");
    await new Promise((r) => setTimeout(r, 50));
    for (const t of ["pointerup", "mouseup", "click"]) fire(t);
    await flush();
    await new Promise((r) => setTimeout(r, 300));
  };
  await openPopup();
  await typeQuery("ma");
  await outside();
  await exited();
  expect(document.querySelector("[data-testid=branch-popup]")).toBeNull();
  await openPopup();
  expect(search().value).toBe("");
  document.querySelector<HTMLElement>("[data-testid=branch-popup-more]")!.click(); await settle();
  await flush();
  await outside();
  await exited();
  expect(document.querySelector("[data-testid=branch-popup]")).toBeNull();
});

it("Esc with the actions open closes only them; a printable key on an action goes to the search box", async () => {
  await mount(fake(withRefs()));
  await openPopup();
  document.querySelector<HTMLElement>("[data-testid=branch-popup-more]")!.click(); await settle();
  await flush();
  const item = byId("branch-push");
  item.focus(); await settle();
  item.dispatchEvent(new KeyboardEvent("keydown", { key: "t", bubbles: true, cancelable: true })); await settle();
  expect(document.activeElement).toBe(search());
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
  await flush();
  expect(document.querySelector("[data-testid=branch-popup-sub]")).toBeNull();
  expect(byId("branch-popup")).not.toBeNull();
});

// ---- GH-722: palette commands (panel-ask.ts) ----
const ask = async (a: Parameters<typeof askPanel>[0]) => {
  askPanel(a);
  await flush();
  await flush();
};

it("GH-722: a Smart checkout ask lists the other branches under a pick header, and picking one checks it out with smart", async () => {
  branchCount = 3;
  const c = fake(history(3));
  await mount(c);
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await ask({ kind: "branch", action: "checkoutSmart" });
  expect(byId("branch-popup-pick").textContent).toContain("Smart checkout");
  // The current branch is not offered.
  expect(popupRows()).toEqual(["b0", "b1"]);
  document.querySelectorAll<HTMLElement>("[data-testid=branch-popup-row]")[0]!.click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.checkout")).toEqual([{ type: "git.checkout", cwd: "/p", ref: "refs/heads/b0", smart: true }]);
  await exited();
  expect(document.querySelector("[data-testid=branch-popup]")).toBeNull();
});

it("GH-722: a Checkout ask also offers remote branches and sends no smart flag", async () => {
  const c = fake(history(3));
  await mount(c);
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await ask({ kind: "branch", action: "checkout" });
  expect(popupRows()).toEqual(["origin/main"]);
  document.querySelector<HTMLElement>("[data-testid=branch-popup-row]")!.click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.checkout")).toEqual([{ type: "git.checkout", cwd: "/p", ref: "refs/remotes/origin/main" }]);
});

it("GH-722: a Merge ask takes local branches only; picking one opens the merge confirm dialog, a blocked one shows its reason", async () => {
  branchCount = 3;
  const c = fake(history(3));
  await mount(c);
  await ask({ kind: "branch", action: "merge" });
  expect(popupRows()).toEqual(["b0", "b1"]);
  branchInfo = (ref) => infoMain({ ref, merge: undefined, why: { merge: "Merging is blocked: a rebase is in progress" } });
  document.querySelectorAll<HTMLElement>("[data-testid=branch-popup-row]")[0]!.click(); await settle();
  await flush();
  expect(byId("branch-popup-pick-note").textContent).toContain("rebase is in progress");
  expect(byId("git-merge-dialog")).toBeNull();
  branchInfo = (ref) => infoMain({ ref });
  document.querySelectorAll<HTMLElement>("[data-testid=branch-popup-row]")[1]!.click(); await settle();
  await flush();
  expect(byId("git-merge-dialog")).not.toBeNull();
  await exited();
  expect(document.querySelector("[data-testid=branch-popup]")).toBeNull();
  byId("git-merge-cancel").click(); await settle();
});

it("GH-722: a New branch ask opens the New branch dialog; a Stash ask opens the stash message dialog", async () => {
  const c = fake(history(3));
  await mount(c);
  await ask({ kind: "branch", action: "new" });
  expect(byId("git-new-branch-dialog")).not.toBeNull();
  byId("git-new-branch-cancel").click(); await settle();
  await ask({ kind: "stash" });
  expect(el.querySelector("[data-testid=stash-section]")).not.toBeNull();
  expect(byId("git-stash-push-dialog")).not.toBeNull();
  byId("git-stash-push-cancel").click(); await settle();
});

// ---- GH-666: New Tag and Remove Tag ----
const tagged = (): GitCommit[] => {
  const h = history(3);
  h[1] = { ...h[1]!, refs: ["refs/tags/v1"] };
  return h;
};
const fillField = (e: HTMLElement, v: string) =>
  act(async () => {
    const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(e, v);
    e.dispatchEvent(new Event("input", { bubbles: true }));
  });

it("a tag chip menu starts with Remove Tag…, then the commit group with New Tag… and Remove Tag <name>…", async () => {
  const c = fake(tagged());
  await mount(c);
  await menuAt(chip("refs/tags/v1"));
  const ids = items().map((i) => i.dataset.testid);
  expect(ids[0]).toBe("tag-remove");
  expect(byId("tag-remove").textContent).toBe("Remove Tag…");
  expect(ids).toContain("tag-new");
  expect(byId("tag-remove-v1").textContent).toBe("Remove Tag v1…");
  expect(ids.indexOf("tag-new")).toBeGreaterThan(ids.indexOf("branch-new"));
  expect(c.sent.some((m) => m.type === "git.branch")).toBe(false);
});

it("a row menu has New Tag… and one Remove Tag <name>… per tag of the commit", async () => {
  const c = fake(tagged());
  await mount(c);
  await menuAt(rowOf(hash(2)));
  expect(byId("tag-new").textContent).toBe("New Tag…");
  expect(byId("tag-remove")).toBeNull();
  expect(byId("tag-remove-v1").textContent).toBe("Remove Tag v1…");
  await closeMenu();
  await menuAt(rowOf(hash(1)));
  expect(byId("tag-new")).not.toBeNull();
  expect(byId("tag-remove-v1")).toBeNull();
});

it("New Tag: the command follows the message (lightweight to annotated) and Create sends that argv", async () => {
  const c = fake(tagged());
  await mount(c);
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await menuAt(rowOf(hash(1)));
  byId("tag-new").click(); await settle();
  expect(byId("git-new-tag-confirm").hasAttribute("disabled")).toBe(true);
  expect(byId("git-command").textContent).toBe("git tag <name> " + hash(1));
  await fillField(byId("git-new-tag-name"), "v2");
  expect(byId("git-new-tag-confirm").hasAttribute("disabled")).toBe(false);
  expect(byId("git-command").textContent).toBe("git tag v2 " + hash(1));
  await fillField(byId("git-new-tag-message"), "first release");
  expect(byId("git-command").textContent).toBe(`git tag -a -m "first release" v2 ${hash(1)}`);
  byId("git-new-tag-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.tagCreate")).toEqual([{ type: "git.tagCreate", cwd: "/p", hash: hash(1), name: "v2", message: "first release", argv: ["tag", "-a", "-m", "first release", "v2", hash(1)] }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Created tag v2 at 0000000");
});

it("New Tag without a message sends a lightweight tag with no message field", async () => {
  const c = fake(tagged());
  await mount(c);
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await menuAt(rowOf(hash(1)));
  byId("tag-new").click(); await settle();
  await fillField(byId("git-new-tag-name"), "  v3  ");
  byId("git-new-tag-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.tagCreate")).toEqual([{ type: "git.tagCreate", cwd: "/p", hash: hash(1), name: "v3", argv: ["tag", "v3", hash(1)] }]);
});

it("Remove Tag: a checkbox only for a remote that has the tag, the command follows it, the request carries remotes", async () => {
  const c = fake(tagged());
  await mount(c);
  tagRemotes = { origin: hash(2), backup: undefined, broken: "fail" };
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await menuAt(chip("refs/tags/v1"));
  byId("tag-remove").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.tag")).toEqual([{ type: "git.tag", cwd: "/p", name: "v1" }]);
  expect(c.sent.filter((m) => m.type === "git.tagRemote").map((m) => (m as { remote?: string }).remote).sort()).toEqual(["backup", "broken", "origin"]);
  expect(byId("git-remove-tag-remote-origin")).not.toBeNull();
  expect((byId("git-remove-tag-remote-origin") as HTMLInputElement).checked).toBe(false);
  expect(byId("git-remove-tag-remote-backup")).toBeNull();
  expect(byId("git-remove-tag-remote-broken")).toBeNull();
  expect(byId("git-remove-tag-dialog").textContent).toContain("Could not check broken: fatal: could not read");
  expect(byId("git-remove-tag-dialog").textContent).not.toContain("second line");
  expect(byId("git-command").textContent).toBe("git tag -d v1");
  byId("git-remove-tag-remote-origin").click(); await settle();
  const push = ["-c", "core.fsmonitor=false", "-c", "protocol.ext.allow=never", "push", "--no-recurse-submodules", `--force-with-lease=refs/tags/v1:${hash(2)}`, "origin", "--delete", "refs/tags/v1"];
  expect(byId("git-command").textContent).toBe(`git ${push.join(" ")}\ngit tag -d v1`);
  byId("git-remove-tag-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.tagDelete")).toEqual([{ type: "git.tagDelete", cwd: "/p", name: "v1", hash: hash(2), argv: ["tag", "-d", "v1"], remotes: [{ remote: "origin", hash: hash(2), argv: push }] }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Deleted tag v1 locally and on origin");
});

it("Remove Tag with no remote checked sends no remotes and reports a local delete", async () => {
  const c = fake(tagged());
  await mount(c);
  tagRemotes = { origin: hash(2) };
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await menuAt(rowOf(hash(2)));
  byId("tag-remove-v1").click(); await settle();
  await flush();
  byId("git-remove-tag-confirm").click(); await settle();
  await flush();
  expect(c.sent.filter((m) => m.type === "git.tagDelete")).toEqual([{ type: "git.tagDelete", cwd: "/p", name: "v1", hash: hash(2), argv: ["tag", "-d", "v1"] }]);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Deleted tag v1");
});

// ---- GH-666: New Tag signing (tag.gpgSign) ----
const openNewTag = async (c: ReturnType<typeof fake>, name = "v2") => {
  await mount(c);
  await menuAt(rowOf(hash(1)));
  byId("tag-new").click(); await settle();
  await flush();
  if (name) await fillField(byId("git-new-tag-name"), name);
};
const tagCreates = (c: ReturnType<typeof fake>) => c.sent.filter((m) => m.type === "git.tagCreate");

it("New Tag reads the signing config when it opens and shows it; no signing configured: no toggle default, plain command", async () => {
  const c = fake(tagged());
  tagSigning = { gpgSign: false, format: "openpgp", key: "ABCD1234" };
  await openNewTag(c, "");
  expect(c.sent.filter((m) => m.type === "git.tagSigning")).toEqual([{ type: "git.tagSigning", cwd: "/p" }]);
  expect((byId("git-new-tag-sign") as HTMLInputElement).checked).toBe(false);
  expect(byId("git-new-tag-signing").textContent).toContain("openpgp");
  expect(byId("git-new-tag-signing").textContent).toContain("ABCD1234");
  await fillField(byId("git-new-tag-name"), "v2");
  expect(byId("git-command").textContent).toBe("git tag v2 " + hash(1));
  byId("git-new-tag-cancel").click(); await settle();
  expect(c.sent.some((m) => m.type === "git.tagCancel")).toBe(false);
});

it("New Tag with tag.gpgSign on: the toggle starts on, the command is a signed one, and switching it off adds --no-sign", async () => {
  const c = fake(tagged());
  tagSigning = { gpgSign: true, format: "ssh" };
  await openNewTag(c);
  expect((byId("git-new-tag-sign") as HTMLInputElement).checked).toBe(true);
  expect(byId("git-command").textContent).toBe(`git tag -s -m v2 v2 ${hash(1)}`);
  await fillField(byId("git-new-tag-message"), "first");
  expect(byId("git-command").textContent).toBe(`git tag -s -m first v2 ${hash(1)}`);
  byId("git-new-tag-sign").click(); await settle();
  expect(byId("git-command").textContent).toBe(`git tag -a --no-sign -m first v2 ${hash(1)}`);
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  byId("git-new-tag-confirm").click(); await settle();
  await flush();
  expect(tagCreates(c)).toEqual([{ type: "git.tagCreate", cwd: "/p", hash: hash(1), name: "v2", message: "first", sign: false, argv: ["tag", "-a", "--no-sign", "-m", "first", "v2", hash(1)] }]);
  expect(byId("git-new-tag-dialog")).toBeNull();
});

it("a signed create keeps the dialog open with a waiting line and closes with the result line on success", async () => {
  const c = fake(tagged());
  tagSigning = { gpgSign: false, format: "openpgp" };
  await openNewTag(c);
  byId("git-new-tag-sign").click(); await settle();
  expect(byId("git-command").textContent).toBe(`git tag -s -m v2 v2 ${hash(1)}`);
  let done!: () => void;
  writeReply = () => new Promise((r) => (done = () => r({ written: { output: "", refs: "s2" } })));
  byId("git-new-tag-confirm").click(); await settle();
  await flush();
  expect(tagCreates(c)).toEqual([{ type: "git.tagCreate", cwd: "/p", hash: hash(1), name: "v2", sign: true, argv: ["tag", "-s", "-m", "v2", "v2", hash(1)] }]);
  expect(byId("git-new-tag-dialog")).not.toBeNull();
  expect(byId("git-new-tag-waiting").textContent).toContain("passphrase");
  expect(byId("git-new-tag-confirm").hasAttribute("disabled")).toBe(true);
  await done(); await settle();
  await flush();
  expect(byId("git-new-tag-dialog")).toBeNull();
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Created tag v2");
});

it("Cancel while signing sends git.tagCancel and closes the dialog", async () => {
  const c = fake(tagged());
  tagSigning = { gpgSign: true, format: "openpgp" };
  await openNewTag(c);
  let fail!: () => void;
  writeReply = () => new Promise((_, rej) => (fail = () => rej(Object.assign(new Error("Cancelled"), { code: "cancelled" }))));
  byId("git-new-tag-confirm").click(); await settle();
  await flush();
  byId("git-new-tag-cancel").click(); await settle();
  expect(c.sent.filter((m) => m.type === "git.tagCancel")).toEqual([{ type: "git.tagCancel", cwd: "/p" }]);
  expect(byId("git-new-tag-dialog")).toBeNull();
  await fail(); await settle();
  await flush();
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")).toBeNull();
});

it("a signing failure stays in the dialog (the user can retry unsigned) instead of a result line", async () => {
  const c = fake(tagged());
  tagSigning = { gpgSign: true, format: "openpgp" };
  await openNewTag(c);
  writeReply = async () => {
    throw Object.assign(new Error("signing did not finish: gpg passphrase prompt?"), { code: "git_failed" });
  };
  byId("git-new-tag-confirm").click(); await settle();
  await flush();
  expect(byId("git-new-tag-dialog")).not.toBeNull();
  expect(byId("git-new-tag-error").textContent).toBe("signing did not finish: gpg passphrase prompt?");
  expect(byId("git-new-tag-waiting")).toBeNull();
  expect(byId("git-new-tag-confirm").hasAttribute("disabled")).toBe(false);
  byId("git-new-tag-sign").click(); await settle();
  expect(byId("git-new-tag-error")).toBeNull();
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  byId("git-new-tag-confirm").click(); await settle();
  await flush();
  expect(byId("git-new-tag-dialog")).toBeNull();
});

// ---- GH-667: Compare with Local, Compare Before with Local, Edit Commit Message ----
const ids = () => items().map((i) => i.dataset.testid);
const reqs = (c: ReturnType<typeof fake>, type: string) => c.sent.filter((m) => m.type === type);
const COMPARE_FILES = [
  { status: "M", path: "a.txt", added: 2, removed: 1 },
  { status: "A", path: "work.txt", added: 3, removed: 0, untracked: true },
  { status: "D", path: "gone.txt", added: 0, removed: 4 },
] as const;

it("Compare Before with Local is disabled on a root commit with a reason; Edit Commit Message shows why.reword when unavailable", async () => {
  const c = fake(history(3));
  rewordOff = "Already pushed to origin/main";
  await mount(c);
  await menuAt(rowOf(hash(1)));
  expect(byId("commit-compare-before").hasAttribute("data-disabled")).toBe(true);
  expect(byId("commit-compare-before").textContent).toContain("First commit: nothing before it");
  expect(byId("commit-compare").hasAttribute("data-disabled")).toBe(false);
  expect(byId("commit-reword").hasAttribute("data-disabled")).toBe(true);
  expect(byId("commit-reword").textContent).toContain("Already pushed to origin/main");
  byId("commit-reword").click(); await settle();
  expect(byId("git-reword-dialog")).toBeNull();
});

it("Compare with Local asks git.diff base commit for the hash, lists the files and marks untracked ones; Back returns to the details", async () => {
  const c = fake(history(3));
  diffReply = async () => ({ diff: { prefix: "", base: hash(2), files: [...COMPARE_FILES] } });
  await mount(c);
  await menuAt(rowOf(hash(2)));
  byId("commit-compare").click(); await settle();
  await flush();
  expect(reqs(c, "git.diff")).toEqual([{ type: "git.diff", cwd: "/p", base: "commit", ref: hash(2) }]);
  expect(byId("compare-title").textContent).toBe(`${hash(2).slice(0, 7)} ↔ Local`);
  const files = [...document.querySelectorAll("[data-testid=compare-file]")];
  expect(files.map((f) => f.textContent)).toEqual([expect.stringContaining("a.txt"), expect.stringContaining("work.txt"), expect.stringContaining("gone.txt")]);
  expect(files[1]!.textContent).toContain("untracked");
  expect(el.querySelector("[data-testid=commit-file]")).toBeNull();
  expect(rowOf(hash(2)).getAttribute("aria-selected")).toBe("true");
  byId("compare-back").click(); await settle();
  expect(el.querySelector("[data-testid=git-compare]")).toBeNull();
  expect(el.querySelector("[data-testid=commit-details]")!.textContent).toContain("commit 2");
});

it("Compare Before with Local asks git.diff with the first parent and titles both hashes", async () => {
  const c = fake(history(3));
  await mount(c);
  await menuAt(rowOf(hash(2)));
  byId("commit-compare-before").click(); await settle();
  await flush();
  expect(reqs(c, "git.diff")).toEqual([{ type: "git.diff", cwd: "/p", base: "commit", ref: hash(1) }]);
  expect(byId("compare-title").textContent).toBe(`Before ${hash(2).slice(0, 7)} (${hash(1).slice(0, 7)}) ↔ Local`);
  expect(el.textContent).toContain("No differences");
});

it("a compare error shows as an alert; Refresh asks again; selecting another commit ends the compare", async () => {
  const c = fake(history(3));
  diffReply = async () => {
    throw Object.assign(new Error("Invalid base"), { code: "bad_request" });
  };
  await mount(c);
  await menuAt(rowOf(hash(2)));
  byId("commit-compare").click(); await settle();
  await flush();
  expect(el.querySelector("[data-testid=compare-error]")!.textContent).toBe("Invalid base");
  expect(el.querySelector("[data-testid=compare-error]")!.getAttribute("role")).toBe("alert");
  diffReply = async () => ({ diff: { prefix: "", files: [...COMPARE_FILES] } });
  byId("compare-refresh").click(); await settle();
  await flush();
  expect(reqs(c, "git.diff")).toHaveLength(2);
  expect(el.querySelector("[data-testid=compare-error]")).toBeNull();
  expect(document.querySelectorAll("[data-testid=compare-file]")).toHaveLength(3);
  rowOf(hash(1)).dispatchEvent(new MouseEvent("click", { bubbles: true })); await settle();
  await flush();
  expect(el.querySelector("[data-testid=git-compare]")).toBeNull();
});

it("a compare file press reads the base side with git.fileAt and the work tree side with fs.read of the absolute path; Back returns to the list", async () => {
  const c = fake(history(3));
  diffReply = async () => ({ diff: { prefix: "sub/", base: hash(2), files: [{ status: "R", oldPath: "old.txt", path: "sub/new.txt" }, { status: "A", path: "sub/work.txt", untracked: true }, { status: "D", path: "sub/gone.txt" }] } });
  await mount(c);
  await menuAt(rowOf(hash(2)));
  byId("commit-compare").click(); await settle();
  await flush();
  // cwd "/p" with prefix "sub/": the repository top is "/".
  el.querySelectorAll<HTMLElement>("[data-testid=compare-file]")[0]!.click(); await settle();
  await flush();
  expect(reqs(c, "git.fileAt")).toEqual([{ type: "git.fileAt", cwd: "/p", hash: hash(2), path: "old.txt" }]);
  expect(reqs(c, "fs.read").map((m) => m.path)).toEqual(["/sub/new.txt"]);
  expect(el.querySelector("[data-testid=commit-file-diff]")).not.toBeNull();
  el.querySelector<HTMLElement>("[data-testid=commit-back]")!.click(); await settle();
  expect(document.querySelectorAll("[data-testid=compare-file]")).toHaveLength(3);
  // Added: no base read; deleted: no work tree read.
  c.sent.length = 0;
  el.querySelectorAll<HTMLElement>("[data-testid=compare-file]")[1]!.click(); await settle();
  await flush();
  expect(reqs(c, "git.fileAt")).toEqual([]);
  expect(reqs(c, "fs.read")).toHaveLength(1);
  el.querySelector<HTMLElement>("[data-testid=commit-back]")!.click(); await settle();
  c.sent.length = 0;
  el.querySelectorAll<HTMLElement>("[data-testid=compare-file]")[2]!.click(); await settle();
  await flush();
  expect(reqs(c, "git.fileAt")).toHaveLength(1);
  expect(reqs(c, "fs.read")).toEqual([]);
});

const openReword = async (c: ReturnType<typeof fake>, h = hash(3)) => {
  await mount(c);
  await menuAt(rowOf(h));
  byId("commit-reword").click(); await settle();
  await flush();
};

it("Edit Commit Message of HEAD: prefilled with the message, Save disabled until changed, the command follows the text, Save sends the builder's argv", async () => {
  const c = fake(history(3));
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await openReword(c);
  expect(reqs(c, "git.commit").at(-1)).toEqual({ type: "git.commit", cwd: "/p", hash: hash(3) });
  const msg = byId("git-reword-message") as HTMLTextAreaElement;
  expect(msg.value).toBe("commit 3\n\nbody text");
  expect(byId("git-reword-confirm").hasAttribute("disabled")).toBe(true);
  expect(byId("git-command").textContent).toBe(`git commit --amend --only --allow-empty -m "commit 3\\n\\nbody text"`);
  await fillField(msg, "new subject");
  expect(byId("git-reword-confirm").hasAttribute("disabled")).toBe(false);
  expect(byId("git-command").textContent).toBe('git commit --amend --only --allow-empty -m "new subject"');
  await fillField(msg, "   ");
  expect(byId("git-reword-confirm").hasAttribute("disabled")).toBe(true);
  await fillField(msg, "new subject");
  byId("git-reword-confirm").click(); await settle();
  await flush();
  expect(reqs(c, "git.reword")).toEqual([{ type: "git.reword", cwd: "/p", hash: hash(3), message: "new subject", headRef: "refs/heads/main", headHash: hash(3), argv: [["commit", "--amend", "--only", "--allow-empty", "-m", "new subject"]] }]);
  expect(byId("git-reword-dialog")).toBeNull();
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain(`Edited message of ${hash(3).slice(0, 7)}`);
});

it("Edit Commit Message of an older commit shows two command lines and the rebase text; a stopped rebase points to the Changes tab", async () => {
  const c = fake(history(3));
  writeReply = async () => ({ written: { output: "", refs: "s2", operation: { kind: "rebase", conflicted: [] } } });
  await openReword(c, hash(2));
  expect(byId("git-reword-dialog").textContent).toContain("Rewrites the later commits of main with a rebase");
  await fillField(byId("git-reword-message"), "renamed");
  const lines = byId("git-command").textContent!.split("\n");
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain(`git commit --only --allow-empty --no-verify -m`);
  expect(lines[1]).toBe(`git -c sequence.editor=: rebase -i --autosquash --autostash ${hash(1)}`);
  byId("git-reword-confirm").click(); await settle();
  await flush();
  expect((reqs(c, "git.reword")[0] as unknown as { argv: unknown[] }).argv).toHaveLength(2);
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("stopped: see the Changes tab");
});

it("Ctrl+Enter in the message saves; Enter alone does not", async () => {
  const c = fake(history(3));
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  await openReword(c);
  const msg = byId("git-reword-message");
  await fillField(msg, "two\nlines");
  msg.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await settle();
  expect(reqs(c, "git.reword")).toHaveLength(0);
  msg.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })); await settle();
  await flush();
  expect(reqs(c, "git.reword")).toHaveLength(1);
});

it("a signed edit keeps the dialog open with a status line, Cancel sends git.rewordCancel and closes, no result line", async () => {
  const c = fake(history(3));
  rewordSigns = true;
  await openReword(c);
  await fillField(byId("git-reword-message"), "signed");
  let fail!: () => void;
  writeReply = () => new Promise((_, rej) => (fail = () => rej(Object.assign(new Error("Cancelled"), { code: "cancelled" }))));
  byId("git-reword-confirm").click(); await settle();
  await flush();
  expect(byId("git-reword-dialog")).not.toBeNull();
  expect(byId("git-reword-waiting").textContent).toContain("enter your passphrase if asked");
  expect(byId("git-reword-confirm").hasAttribute("disabled")).toBe(true);
  byId("git-reword-cancel").click(); await settle();
  expect(reqs(c, "git.rewordCancel")).toEqual([{ type: "git.rewordCancel", cwd: "/p" }]);
  expect(byId("git-reword-dialog")).toBeNull();
  await fail(); await settle();
  await flush();
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")).toBeNull();
});

it("Esc while signing cancels like the Cancel button", async () => {
  const c = fake(history(3));
  rewordSigns = true;
  await openReword(c);
  await fillField(byId("git-reword-message"), "signed");
  writeReply = () => new Promise(() => {});
  byId("git-reword-confirm").click(); await settle();
  await flush();
  await closeMenu();
  expect(reqs(c, "git.rewordCancel")).toHaveLength(1);
  expect(byId("git-reword-dialog")).toBeNull();
});

it("a signing error shows in the dialog, the status line goes, a retry succeeds and closes with the result line", async () => {
  const c = fake(history(3));
  rewordSigns = true;
  await openReword(c);
  await fillField(byId("git-reword-message"), "signed");
  writeReply = async () => {
    throw Object.assign(new Error("signing did not finish: gpg passphrase prompt?"), { code: "git_failed" });
  };
  byId("git-reword-confirm").click(); await settle();
  await flush();
  expect(byId("git-reword-dialog")).not.toBeNull();
  expect(byId("git-reword-error").textContent).toBe("signing did not finish: gpg passphrase prompt?");
  expect(byId("git-reword-waiting")).toBeNull();
  expect(byId("git-reword-confirm").hasAttribute("disabled")).toBe(false);
  writeReply = async () => ({ written: { output: "", refs: "s2" } });
  byId("git-reword-confirm").click(); await settle();
  await flush();
  expect(byId("git-reword-dialog")).toBeNull();
  expect(el.querySelector("[data-testid=graph-remote-result] [role=status]")!.textContent).toContain("Edited message of");
});

it("a failed message load shows an alert and keeps Save disabled", async () => {
  const c = fake(history(3));
  await mount(c);
  await menuAt(rowOf(hash(3)));
  vi.mocked(c.request).mockImplementationOnce(async (m: Req) => (c.sent.push(m), Promise.reject(Object.assign(new Error("Unknown commit"), { code: "bad_request" }))));
  byId("commit-reword").click(); await settle();
  await flush();
  expect(byId("git-reword-load-error").textContent).toBe("Unknown commit");
  expect(byId("git-reword-confirm").hasAttribute("disabled")).toBe(true);
  expect((byId("git-reword-message") as HTMLTextAreaElement).disabled).toBe(true);
  byId("git-reword-cancel").click(); await settle();
});
