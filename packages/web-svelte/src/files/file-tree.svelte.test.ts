// @module-tag user-visible
import type { GitRepo } from "@claude-ui/protocol";
import type { connect } from "@web/client.ts";
import { forgetRepoChoices, getRepoChoice } from "@web/repo-choice.ts";
import { treeClipboard } from "@web/tree-clipboard.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, settle } from "@/git/dialogs-test-utils.svelte";
import FileTree from "./file-tree.svelte";
import type { FileTreeHandle } from "./file-tree.types.ts";

const ent = (path: string, isDir = false) => ({ name: path.split("/").at(-1)!, path, isDir });
const listings: Record<string, ReturnType<typeof ent>[]> = {
  "/p": [ent("/p/src", true), ent("/p/README.md"), ent("/p/package.json"), ent("/p/new.ts")],
  "/p/src": [ent("/p/src/lib", true), ent("/p/src/app.ts")],
  "/p/src/lib": [ent("/p/src/lib/util.ts")],
  "/q": [ent("/q/tools", true), ent("/q/libs", true), ent("/q/far", true), ent("/q/s.ts")],
  "/q/tools": [ent("/q/tools/inner", true)],
  "/q/tools/inner": [ent("/q/tools/inner/x.ts"), ent("/q/tools/inner/y.ts")],
  "/q/libs": [ent("/q/libs/lib", true)],
  "/q/libs/lib": [ent("/q/libs/lib/a.txt")],
};
const diff = { diff: { prefix: "", files: [{ status: "M", path: "src/app.ts" }, { status: "A", path: "new.ts", untracked: true }] } };
const wait = async (ms = 350) => {
  await new Promise((r) => setTimeout(r, ms));
  await settle();
};

let view: ReturnType<typeof render> | undefined;
beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  document.body.innerHTML = "";
  forgetRepoChoices();
  treeClipboard.clear();
  localStorage.clear();
});

async function setup(props: Record<string, unknown> = {}, replies: Record<string, unknown> = {}) {
  const request = vi.fn(async (m: { type: string; path?: string; cwd?: string }) => {
    if (m.type === "fs.list") return { entries: listings[m.path!] ?? [] };
    const reply = replies[m.type];
    if (typeof reply === "function") return reply(m);
    if (m.type in replies) return reply;
    return {};
  });
  const client = { request } as unknown as ReturnType<typeof connect>;
  // Props are a `$state` proxy copy: read the handle through it.
  const handle = { get current() { return (view!.props.handleRef as { current: FileTreeHandle | undefined }).current; } };
  const onOpen = vi.fn();
  view = render(FileTree, { client, cwd: "/p", onOpen, onViewer: () => {}, handleRef: { current: undefined }, ...props });
  await settle();
  const rows = () => [...document.querySelectorAll<HTMLElement>("[role=treeitem]")];
  return {
    request,
    onOpen,
    handle,
    props: view.props,
    rows,
    names: () => rows().map((r) => r.dataset.path!.slice(3)),
    row: (path: string) => rows().find((r) => r.dataset.path === path)!,
  };
}
type T = Awaited<ReturnType<typeof setup>>;

const click = async (el: Element, init: MouseEventInit = {}) => {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }));
  await settle();
};
const key = async (el: Element, k: string, init: KeyboardEventInit = {}) => {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
  await settle();
};
const ctxMenu = async (el: Element) => {
  el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 }));
  await settle();
};
const menuIds = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((i) => i.dataset.testid!.replace("tree-menu-", ""));
const menuItem = (id: string) => document.querySelector<HTMLElement>(`[data-testid="tree-menu-${id}"]`)!;
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const typeInto = async (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
const nameInput = () => document.querySelector<HTMLInputElement>('[data-testid="tree-name-input"]');
const sent = (t: T, type: string) => t.request.mock.calls.map((c) => c[0] as { type: string; path?: string; name?: string; dir?: boolean; dryRun?: boolean }).filter((m) => m.type === type);
const sel = (t: T) => t.rows().filter((r) => r.getAttribute("aria-selected") === "true").map((r) => r.dataset.path);

it("renders a flat ARIA tree: role=tree, treeitems with aria-level, aria-expanded on dirs, one tabindex=0 row", async () => {
  const t = await setup();
  expect(document.querySelector("[role=tree]")).not.toBeNull();
  expect(t.names()).toEqual(["src", "README.md", "package.json", "new.ts"]);
  expect(t.row("/p/src").getAttribute("aria-expanded")).toBe("false");
  expect(t.row("/p/README.md").hasAttribute("aria-expanded")).toBe(false);
  expect(t.rows().every((r) => r.getAttribute("aria-level") === "1")).toBe(true);
  expect(t.rows().filter((r) => r.tabIndex === 0)).toHaveLength(1);
  await click(t.row("/p/src"));
  expect(t.row("/p/src").getAttribute("aria-expanded")).toBe("true");
  expect(t.row("/p/src/app.ts").getAttribute("aria-level")).toBe("2");
});

it("git.diff marks: a modified file shows M, an untracked one U, the parent folder a dot; the name ends with the state", async () => {
  const t = await setup({ gitStamp: "idle|1" }, { "git.diff": diff });
  await wait();
  await click(t.row("/p/src"));
  const mark = (p: string) => t.row(p).querySelector("[data-testid=git-mark]")!;
  expect(mark("/p/src/app.ts").textContent).toBe("M");
  expect(mark("/p/new.ts").textContent).toBe("U");
  expect(mark("/p/src").className).toContain("rounded-full");
  expect(t.row("/p/src/app.ts").textContent!.trim().replace(/\s+/g, " ")).toBe("app.ts M , modified");
  expect(t.row("/p/src").textContent!.trim().replace(/\s+/g, " ")).toBe("src , contains changes");
  expect(t.request).toHaveBeenCalledWith({ type: "git.diff", cwd: "/p", base: "head" });
});

it("no gitStamp or not visible: no git.diff request; a null diff shows no marks", async () => {
  await setup({}, { "git.diff": diff });
  await wait();
  expect(document.querySelector("[data-testid=git-mark]")).toBeNull();
  view?.unmount();
  const hidden = await setup({ gitStamp: "x", visible: false }, { "git.diff": diff });
  await wait();
  expect(hidden.request.mock.calls.some(([m]) => m.type === "git.diff")).toBe(false);
  view?.unmount();
  await setup({ gitStamp: "x" }, { "git.diff": { diff: null } });
  await wait();
  expect(document.querySelector("[data-testid=git-mark]")).toBeNull();
});

it("keyboard: arrows expand, collapse and move; Enter on a file opens it with editor focus, Space without", async () => {
  const t = await setup();
  t.row("/p/src").focus();
  await key(t.row("/p/src"), "ArrowRight");
  expect(t.request).toHaveBeenCalledWith({ type: "fs.list", path: "/p/src" });
  expect(t.names()).toContain("src/app.ts");
  await key(t.row("/p/src"), "ArrowRight");
  expect(document.activeElement).toBe(t.row("/p/src/lib"));
  await key(t.row("/p/src/lib"), "ArrowLeft");
  expect(document.activeElement).toBe(t.row("/p/src"));
  await key(t.row("/p/src"), "ArrowDown");
  expect(document.activeElement).toBe(t.row("/p/src/lib"));
  await key(t.row("/p/src/lib"), "End");
  expect(document.activeElement).toBe(t.row("/p/new.ts"));
  await key(t.row("/p/new.ts"), "Enter");
  expect(t.onOpen).toHaveBeenLastCalledWith("/p/new.ts", { focusEditor: true });
  await key(t.row("/p/new.ts"), " ");
  expect(t.onOpen).toHaveBeenLastCalledWith("/p/new.ts", {});
  await key(t.row("/p/new.ts"), "Home");
  await key(t.row("/p/src"), "ArrowLeft");
  expect(t.row("/p/src").getAttribute("aria-expanded")).toBe("false");
});

it("click on a file opens it; double click opens it pinned; type-ahead focuses the match", async () => {
  const t = await setup();
  await click(t.row("/p/README.md"));
  expect(t.onOpen).toHaveBeenLastCalledWith("/p/README.md", {});
  t.row("/p/README.md").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  expect(t.onOpen).toHaveBeenLastCalledWith("/p/README.md", { pinned: true });
  t.row("/p/src").focus();
  for (const k of "rea") await key(document.activeElement!, k);
  expect(document.activeElement).toBe(t.row("/p/README.md"));
});

it("filter: fs.search after the debounce shows hits as a tree; an empty answer says so; Esc clears and restores the tree", async () => {
  const t = await setup({}, { "fs.search": { paths: ["src/lib/util.ts"] } });
  const input = document.querySelector<HTMLInputElement>("input[type=search]")!;
  expect(input.getAttribute("aria-label")).toBe("Filter files");
  await typeInto(input, "util");
  await wait(200);
  expect(t.request).toHaveBeenCalledWith({ type: "fs.search", cwd: "/p", query: "util" });
  expect(t.names()).toEqual(["src", "src/lib", "src/lib/util.ts"]);
  t.request.mockImplementation(async (m: { type: string }) => (m.type === "fs.search" ? { paths: [] } : { entries: [] }));
  await typeInto(input, "nothing");
  await wait(200);
  expect(document.querySelector("[role=status]")!.textContent).toBe("No matching files.");
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await settle();
  expect(input.value).toBe("");
});

it("the handle: collapseAll clears the expanded dirs; reveal expands the ancestors and focuses the row; refreshDir lists again", async () => {
  const t = await setup();
  await click(t.row("/p/src"));
  await t.handle.current!.collapseAll();
  await settle();
  expect(t.names()).toEqual(["src", "README.md", "package.json", "new.ts"]);
  await t.handle.current!.reveal("/p/src/lib/util.ts", true);
  await settle();
  expect(t.names()).toContain("src/lib/util.ts");
  expect(document.activeElement).toBe(t.row("/p/src/lib/util.ts"));
  const n = sent(t, "fs.list").length;
  await t.handle.current!.refreshDir("/p/src");
  expect(sent(t, "fs.list")).toHaveLength(n + 1);
});

it("reveal keeps the row below the sticky filter box (scroll-margin-top = its bottom edge in the scroller)", async () => {
  const t = await setup();
  const box = document.querySelector<HTMLElement>("input[type=search]")!.parentElement!;
  box.getBoundingClientRect = () => ({ bottom: 41 }) as DOMRect;
  box.parentElement!.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  const seen: string[] = [];
  const orig = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: HTMLElement) {
    seen.push(this.style.scrollMarginTop);
  };
  await t.handle.current!.reveal("/p/README.md", false);
  await settle();
  Element.prototype.scrollIntoView = orig;
  expect(seen.at(-1)).toBe("41px");
});

it("auto-reveal: changing activePath expands its ancestors without moving focus", async () => {
  const t = await setup();
  const before = document.activeElement;
  t.props.activePath = "/p/src/lib/util.ts";
  await wait(20);
  expect(t.names()).toContain("src/lib/util.ts");
  expect(document.activeElement).toBe(before);
  expect(t.row("/p/src/lib/util.ts").getAttribute("aria-selected")).toBe("true");
});

it("rows are 44px below md and on touch; the filter field is 44px there and 16px text", async () => {
  const t = await setup();
  expect(t.row("/p/src").className).toContain("max-md:h-11");
  expect(t.row("/p/src").className).toContain("pointer-coarse:h-11");
  const f = document.querySelector("input")!.className;
  expect(f).toContain("max-md:h-11");
  expect(f).toContain("text-base");
});

it("right click opens the menu of the row under it: file, folder, empty space; commands run", async () => {
  const onCopy = vi.fn();
  const onMention = vi.fn();
  const t = await setup({ onCopy, onMention });
  await ctxMenu(t.row("/p/README.md"));
  expect(menuIds()).toEqual(["open", "viewer", "cut", "copy", "mention", "copyPath", "copyRel", "rename", "duplicate", "delete"]);
  expect(menuItem("rename").getAttribute("aria-keyshortcuts")).toBe("F2");
  menuItem("mention").click();
  await settle();
  expect(onMention).toHaveBeenLastCalledWith([{ path: "/p/README.md", isDir: false }]);
  await ctxMenu(t.row("/p/src"));
  expect(menuIds()).toEqual(["newFile", "newFolder", "cut", "copy", "paste", "mention", "copyPath", "copyRel", "rename", "delete", "collapse"]);
  menuItem("copyRel").click();
  await settle();
  expect(onCopy).toHaveBeenLastCalledWith("src", "relative path");
  await ctxMenu(document.querySelector('[data-testid="tree-empty-space"]')!);
  expect(menuIds()).toEqual(["newFile", "newFolder", "paste", "refresh"]);
});

it("the file dialog's own tree (no onViewer) has no Open in file dialog item", async () => {
  const t = await setup({ onViewer: undefined });
  await ctxMenu(t.row("/p/README.md"));
  expect(menuIds()).not.toContain("viewer");
});

it("New file: the input is the folder's first child; Enter sends fs.create and opens the file pinned; Escape sends nothing; an invalid or taken name shows an alert", async () => {
  const t = await setup({}, { "fs.create": (m: { path: string }) => ({ path: m.path }) });
  await ctxMenu(t.row("/p/src"));
  menuItem("newFile").click();
  await settle();
  await settle();
  const input = nameInput()!;
  expect(input.getAttribute("aria-label")).toBe("New file name in src");
  expect(document.activeElement).toBe(input);
  expect(t.names().slice(0, 2)).toEqual(["src", "src/lib"]);
  await typeInto(input, "a/b");
  expect(q("tree-name-message")!.textContent).toBe("A name cannot contain / or \\.");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  await typeInto(input, "app.ts");
  expect(document.querySelector('[role="alert"]')!.textContent).toBe("A file or folder named “app.ts” already exists here.");
  await key(input, "Enter");
  expect(sent(t, "fs.create")).toHaveLength(0);
  await key(input, "Escape");
  expect(nameInput()).toBeNull();
  expect(document.activeElement).toBe(t.row("/p/src"));
  await ctxMenu(t.row("/p/src"));
  menuItem("newFile").click();
  await settle();
  await settle();
  await typeInto(nameInput()!, "x.ts");
  await key(nameInput()!, "Enter");
  await settle();
  expect(sent(t, "fs.create")).toEqual([{ type: "fs.create", path: "/p/src/x.ts" }]);
  expect(t.onOpen).toHaveBeenLastCalledWith("/p/src/x.ts", { pinned: true, focusEditor: true });
  expect(nameInput()).toBeNull();
});

it("a daemon refusal keeps the input with the message", async () => {
  const t = await setup({}, { "fs.create": () => { throw Object.assign(new Error("refused"), { code: "exists" }); } });
  await ctxMenu(t.row("/p/src"));
  menuItem("newFile").click();
  await settle();
  await settle();
  await typeInto(nameInput()!, "fresh.ts");
  await key(nameInput()!, "Enter");
  await settle();
  expect(nameInput()!.value).toBe("fresh.ts");
  expect(document.querySelector('[role="alert"]')!.textContent).toBe("A file or folder named “fresh.ts” already exists here.");
  await typeInto(nameInput()!, "fresh2.ts");
  expect(q("tree-name-message")).toBeNull();
});

it("F2 renames: the name without its extension is selected, Enter sends fs.rename, onMoved is called, the renamed row is focused; typing does not reach the tree", async () => {
  const onMoved = vi.fn();
  const lists: Record<string, ReturnType<typeof ent>[]> = { ...listings };
  const t = await setup({ onMoved }, { "fs.rename": () => ({ path: "/p/src/main.ts" }) });
  await click(t.row("/p/src"));
  lists["/p/src"] = [ent("/p/src/lib", true), ent("/p/src/main.ts")];
  const base = t.request.getMockImplementation()!;
  t.request.mockImplementation((async (m: { type: string; path?: string }) => (m.type === "fs.list" ? { entries: lists[m.path!] ?? [] } : base(m))) as never);
  t.row("/p/src/app.ts").focus();
  await key(t.row("/p/src/app.ts"), "F2");
  await settle();
  const input = nameInput()!;
  expect(input.getAttribute("aria-label")).toBe("Rename app.ts");
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3]);
  await key(input, "p");
  await key(input, "ArrowDown");
  expect(document.activeElement).toBe(input);
  await typeInto(input, "main.ts");
  await key(input, "Enter");
  await settle();
  await settle();
  expect(sent(t, "fs.rename")).toEqual([{ type: "fs.rename", path: "/p/src/app.ts", name: "main.ts" }]);
  expect(onMoved).toHaveBeenCalledWith("/p/src/app.ts", "/p/src/main.ts");
  expect(document.activeElement).toBe(t.row("/p/src/main.ts"));
});

it("Delete on a folder asks with the count; Cancel sends nothing; Confirm sends fs.delete, calls onDeleted and focuses the next row", async () => {
  const onDeleted = vi.fn();
  const t = await setup({ onDeleted, dirtyUnder: () => 1 }, { "fs.delete": () => ({ files: 2, folders: 1 }) });
  t.row("/p/src").focus();
  await key(t.row("/p/src"), "Delete");
  await settle();
  const dialog = () => q("tree-delete-dialog");
  expect(dialog()!.textContent).toContain("Delete “src”?");
  expect(dialog()!.textContent).toContain("The folder and the 2 files and 1 folder in it are deleted for good. It does not go to the trash.");
  expect(dialog()!.textContent).toContain("1 open file has unsaved changes; it stays open.");
  expect(sent(t, "fs.delete")).toEqual([{ type: "fs.delete", path: "/p/src", dryRun: true }]);
  q("tree-delete-cancel")!.click();
  await settle();
  expect(sent(t, "fs.delete")).toHaveLength(1);
  await key(t.row("/p/src"), "Delete");
  await settle();
  q("tree-delete-confirm")!.click();
  await settle();
  await settle();
  expect(sent(t, "fs.delete").at(-1)).toEqual({ type: "fs.delete", path: "/p/src" });
  expect(onDeleted).toHaveBeenCalledWith("/p/src");
  expect(document.activeElement).toBe(t.row("/p/README.md"));
});

it("a failed delete shows the alert line; Dismiss removes it", async () => {
  const t = await setup({}, { "fs.delete": () => { throw Object.assign(new Error("denied"), { code: "permission_denied" }); } });
  await ctxMenu(t.row("/p/README.md"));
  menuItem("delete").click();
  await settle();
  q("tree-delete-confirm")!.click();
  await settle();
  await settle();
  expect(q("tree-op-error")).not.toBeNull();
  document.querySelector<HTMLElement>('[data-testid="tree-op-error"] button')!.click();
  await settle();
  expect(q("tree-op-error")).toBeNull();
});

it("Duplicate sends fs.duplicate and focuses the copy", async () => {
  const t = await setup({}, { "fs.duplicate": () => ({ path: "/p/README copy.md" }) });
  const base = t.request.getMockImplementation()!;
  await ctxMenu(t.row("/p/README.md"));
  listings["/p"] = [...listings["/p"]!, ent("/p/README copy.md")];
  try {
    menuItem("duplicate").click();
    await settle();
    await settle();
    expect(sent(t, "fs.duplicate")).toEqual([{ type: "fs.duplicate", path: "/p/README.md" }]);
    expect(document.activeElement).toBe(t.row("/p/README copy.md"));
  } finally {
    listings["/p"] = listings["/p"]!.slice(0, 4);
    void base;
  }
});

const QMAIN: GitRepo = { path: "/q", rel: "", kind: "main", branch: "main" };
const QINNER: GitRepo = { path: "/q/tools/inner", rel: "tools/inner", kind: "nested", parent: "/q", branch: "main" };
const QLIB: GitRepo = { path: "/q/libs/lib", rel: "libs/lib", kind: "submodule", parent: "/q", branch: "a4a3b80" };
const QFAR: GitRepo = { path: "/q/far", rel: "far", kind: "nested", parent: "/q", outsideRoots: true };
const repos = (list: GitRepo[] = [QMAIN, QINNER, QLIB, QFAR]) => ({ list, projectKey: "proj" });
const diffs: Record<string, unknown> = {
  "/q": { diff: { prefix: "", files: [{ status: "M", path: "s.ts" }, { status: "A", path: "tools/inner/", untracked: true }, { status: "M", path: "libs/lib", submodule: { from: "a", to: "b" } }] } },
  "/q/tools/inner": { diff: { prefix: "", files: [{ status: "A", path: "x.ts", untracked: true }, { status: "M", path: "y.ts" }] } },
  "/q/libs/lib": { diff: { prefix: "", files: [] } },
};
const byCwd = (m: { cwd?: string }) => diffs[m.cwd!] ?? { diff: null };
const mark = (t: T, p: string) => t.row(p).querySelector("[data-testid=git-mark]");

it("with a repository list: one git.diff per readable repository; each file marked by its own repository; repository folders show their icons", async () => {
  const t = await setup({ cwd: "/q", gitStamp: "s", repos: repos() }, { "git.diff": byCwd });
  await wait();
  const cwds = t.request.mock.calls.map(([m]) => m as { type: string; cwd: string }).filter((m) => m.type === "git.diff").map((m) => m.cwd);
  expect(cwds.sort()).toEqual(["/q", "/q/libs/lib", "/q/tools/inner"]);
  expect(t.request).toHaveBeenCalledWith({ type: "git.diff", cwd: "/q/tools/inner", base: "head", exact: true });
  expect(mark(t, "/q/libs")!.className).toContain("rounded-full");
  for (const p of ["/q/tools", "/q/tools/inner", "/q/libs"]) await click(t.row(p));
  expect(mark(t, "/q/tools/inner/x.ts")!.textContent).toBe("U");
  expect(mark(t, "/q/tools/inner/y.ts")!.textContent).toBe("M");
  expect(mark(t, "/q/s.ts")!.textContent).toBe("M");
  expect(mark(t, "/q/far")).toBeNull();
  const lib = mark(t, "/q/libs/lib")!;
  expect(lib.textContent).toBe("M");
  expect(lib.className).not.toContain("rounded-full");
  const icon = (p: string) => t.row(p).querySelector<HTMLElement>("[data-testid=tree-repo-icon]");
  expect(icon("/q/tools/inner")!.getAttribute("aria-label")).toBe("Repository inner, branch main");
  expect(icon("/q/tools/inner")!.title).toBe("main · repository");
  expect(icon("/q/tools/inner")!.querySelector("[data-icon=repo]")).not.toBeNull();
  expect(icon("/q/libs/lib")!.querySelector("[data-icon=archive]")).not.toBeNull();
  expect(icon("/q/far")!.getAttribute("aria-label")).toBe("Repository far, outside the allowed folders");
  expect(icon("/q/tools")).toBeNull();
});

it("Show changes on a repository folder sets the choice to its rel and calls onShowChanges; Show graph calls onShowGraph", async () => {
  const onShowChanges = vi.fn();
  const onShowGraph = vi.fn();
  const t = await setup({ cwd: "/q", gitStamp: "s", repos: repos(), onShowChanges, onShowGraph }, { "git.diff": byCwd });
  await click(t.row("/q/tools"));
  await ctxMenu(t.row("/q/tools/inner"));
  menuItem("repoChanges").click();
  await settle();
  expect(getRepoChoice("proj")).toBe("tools/inner");
  expect(onShowChanges).toHaveBeenCalledWith("/q/tools/inner");
  await ctxMenu(t.row("/q/tools/inner"));
  menuItem("repoGraph").click();
  await settle();
  expect(onShowGraph).toHaveBeenCalled();
});

const pasteEv = async (target: Element) => {
  const e = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
  e.clipboardData = { files: [], items: [], getData: () => "" };
  target.dispatchEvent(e);
  await settle();
};
const walkOne = { entries: [{ rel: "", kind: "file", size: 1, mode: 420 }], bytes: 1 };
const copyReplies = { "fs.walk": walkOne, "fs.copy": (m: { to: string }) => ({ path: m.to }), "fs.rename": (m: { name: string; dir?: string }) => ({ path: `${m.dir ?? "/p/src"}/${m.name}` }) };
const flush = () => wait(20);

it("Ctrl+C on a file, Ctrl+V on a folder: fs.walk, fs.copy to a staging name, one rename; every request carries the side", async () => {
  const t = await setup({ side: "wsl:x" }, copyReplies);
  await key(t.row("/p/README.md"), "c", { ctrlKey: true });
  await pasteEv(t.row("/p/src"));
  await flush();
  expect(sent(t, "fs.walk")).toMatchObject([{ path: "/p/README.md", side: "wsl:x" }]);
  const copy = sent(t, "fs.copy")[0]! as unknown as { from: string; to: string };
  expect(copy).toMatchObject({ from: "/p/README.md", side: "wsl:x" });
  expect(copy.to).toMatch(/^\/p\/src\/\.README\.md\.partial-[0-9a-f]{6}$/);
  expect(sent(t, "fs.rename")).toMatchObject([{ path: copy.to, name: "README.md", side: "wsl:x" }]);
});

it("Cut then Paste on a folder sends fs.rename with dir and calls onMoved; the cut row is dimmed until then", async () => {
  const onMoved = vi.fn();
  const t = await setup({ onMoved }, copyReplies);
  await key(t.row("/p/README.md"), "x", { ctrlKey: true });
  expect(t.row("/p/README.md").className).toContain("opacity-60");
  await pasteEv(t.row("/p/src"));
  await flush();
  expect(sent(t, "fs.rename")).toMatchObject([{ path: "/p/README.md", name: "README.md", dir: "/p/src", side: "local" }]);
  expect(onMoved).toHaveBeenCalledWith("/p/README.md", "/p/src/README.md");
  expect(t.row("/p/README.md").className).not.toContain("opacity-60");
});

const DRAG_TYPE = "application/x-claude-ui-entry";
const dropEv = async (target: Element, data: Record<string, string>) => {
  const e = new Event("drop", { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
  e.dataTransfer = { types: Object.keys(data), getData: (k: string) => data[k] ?? "", files: [], items: [] };
  target.dispatchEvent(e);
  await settle();
};

it("dropping a tree row on a folder asks first, then moves; a drop onto its own folder does nothing", async () => {
  const t = await setup({}, copyReplies);
  const payload = JSON.stringify({ path: "/p/README.md", name: "README.md", isDir: false, side: "local" });
  await dropEv(t.row("/p/src"), { [DRAG_TYPE]: payload });
  expect(q("tree-drop-dialog")!.textContent).toContain("Move “README.md” into “src”?");
  expect(sent(t, "fs.rename")).toHaveLength(0);
  q("tree-drop-confirm")!.click();
  await flush();
  expect(sent(t, "fs.rename")).toMatchObject([{ path: "/p/README.md", dir: "/p/src" }]);
  await dropEv(t.row("/p/package.json"), { [DRAG_TYPE]: payload });
  expect(q("tree-drop-dialog")).toBeNull();
});

const ENTRIES = "application/x-claude-ui-entries";
const dragStart = async (el: Element) => {
  const data: Record<string, string> = {};
  const e = new Event("dragstart", { bubbles: true }) as Event & { dataTransfer: unknown };
  e.dataTransfer = { setData: (k: string, v: string) => (data[k] = v), effectAllowed: "" };
  el.dispatchEvent(e);
  await settle();
  return data;
};

it("Ctrl+click toggles rows into the selection, Shift+click picks the range, Escape clears; dragging a selected row carries every selected row", async () => {
  const t = await setup();
  await click(t.row("/p/src"), { ctrlKey: true });
  await click(t.row("/p/README.md"), { ctrlKey: true });
  expect(sel(t)).toEqual(["/p/src", "/p/README.md"]);
  expect(t.onOpen).not.toHaveBeenCalled();
  expect(t.row("/p/src").getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector("[role=tree]")!.getAttribute("aria-multiselectable")).toBe("true");
  const data = await dragStart(t.row("/p/README.md"));
  expect(JSON.parse(data[ENTRIES]!)).toEqual([{ path: "/p/src", isDir: true }, { path: "/p/README.md", isDir: false }]);
  expect(JSON.parse(data[DRAG_TYPE]!)).toEqual([
    { path: "/p/src", name: "src", isDir: true, side: "local" },
    { path: "/p/README.md", name: "README.md", isDir: false, side: "local" },
  ]);
  await click(t.row("/p/README.md"), { ctrlKey: true });
  await click(t.row("/p/new.ts"), { shiftKey: true });
  expect(sel(t)).toEqual(["/p/README.md", "/p/package.json", "/p/new.ts"]);
  await key(t.row("/p/new.ts"), "Escape");
  expect(sel(t)).toEqual([]);
  await click(t.row("/p/README.md"), { ctrlKey: true });
  await click(t.row("/p/package.json"));
  expect(sel(t)).toEqual([]);
  expect(t.onOpen).toHaveBeenCalledWith("/p/package.json", {});
});

it("a selected path that is no longer visible leaves the selection", async () => {
  const t = await setup();
  await click(t.row("/p/src"));
  await click(t.row("/p/src/app.ts"), { ctrlKey: true });
  await click(t.row("/p/new.ts"), { ctrlKey: true });
  t.row("/p/src").focus();
  await key(t.row("/p/src"), "ArrowLeft");
  expect(sel(t)).toEqual(["/p/new.ts"]);
});
