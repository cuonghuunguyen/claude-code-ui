// @module-tag user-visible
// Ported from packages/web/src/files-panel-layout.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-394 slice B: the Files tab's layout (tree beside the editor from 672px, a drawer below), path header, tab bar and editor chrome.
import { act, createRoot, h, settle } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { connect } from "@web/client.ts";
import FilesPanel from "./files-panel.svelte";

// jsdom has no `inert` property: Svelte sets it as a property, so reflect it to the attribute the way a browser does.
if (!("inert" in HTMLElement.prototype))
  Object.defineProperty(HTMLElement.prototype, "inert", {
    configurable: true,
    get() {
      return this.hasAttribute("inert");
    },
    set(v: boolean) {
      this.toggleAttribute("inert", !!v);
    },
  });

const ent = (path: string, isDir = false) => ({ name: path.split("/").at(-1)!, path, isDir });
const files: Record<string, string> = { "/p/sub/c.ts": "see", "/p/a.ts": "one\ntwo", "/p/b.ts": "bee", "/o/out.ts": "outside" };

/** A ResizeObserver whose width the test sets: `resize(w)` reports `w` for the observed Files panel. */
let observers: { cb: ResizeObserverCallback; target?: Element }[] = [];
const RO = globalThis.ResizeObserver;
beforeEach(() => {
  observers = [];
  globalThis.ResizeObserver = class {
    rec: { cb: ResizeObserverCallback; target?: Element };
    constructor(cb: ResizeObserverCallback) {
      this.rec = { cb };
      observers.push(this.rec);
    }
    observe(t: Element) {
      this.rec.target = t;
    }
    unobserve() {}
    disconnect() {}
  } as never;
});
const resize = (w: number) =>
  act(async () => observers.filter((o) => (o.target as HTMLElement | undefined)?.dataset?.testid === "files-panel").forEach((o) => o.cb([{ contentRect: { width: w } } as ResizeObserverEntry], {} as ResizeObserver)));

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => {
  act(() => root.render(null));
  globalThis.ResizeObserver = RO;
  localStorage.clear();
});
const q = <T extends Element = HTMLElement>(sel: string) => el.querySelector<T>(sel);
const panel = () => q("[data-testid=files-panel]")!;
/** The drawer is kept mounted (so the tree keeps its folders) and `hidden` while closed. */
const drawerOpen = () => {
  const d = q("[data-testid=file-tree-drawer]");
  return !!d && !d.hidden;
};
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function fakeClient() {
  const request = vi.fn(async (m: { type: string; path?: string }) => {
    if (m.type === "fs.list") return { entries: m.path === "/p" ? [ent("/p/a.ts"), ent("/p/b.ts"), ent("/p/sub", true)] : m.path === "/p/sub" ? [ent("/p/sub/c.ts")] : [] };
    if (m.type === "fs.read") return { content: files[m.path!] ?? "", mtime: 1 };
    return {};
  });
  return { request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>;
}
async function show(p: Partial<ComponentProps<typeof FilesPanel>> = {}) {
  const props = { client: fakeClient(), status: "connected" as const, cwd: "/p", onSend: () => {}, showTree: true, onToggleTree: vi.fn(), ...p };
  root.render(FilesPanel, { ...props }); await settle();
  await flush();
  return props;
}

it("from 672px of panel width the tree sits beside the editor; at 671px it is a drawer, closed while a file shows", async () => {
  await show({ openPath: "/p/a.ts" });
  await resize(672);
  expect(panel().dataset.layout).toBe("beside");
  const nav = q("nav#file-tree")!;
  expect(nav).not.toBeNull();
  expect(nav.closest("[data-testid=file-tree-drawer]")).toBeNull();
  // The tree column is a sibling of the editor column, not above it.
  expect(nav.parentElement!.querySelector("[data-testid=code-editor]")).toBeNull();
  expect(q("[data-testid=code-editor]")).not.toBeNull();
  await resize(671);
  expect(panel().dataset.layout).toBe("drawer");
  expect(drawerOpen()).toBe(false);
  expect(q("[data-testid=code-editor]")).not.toBeNull();
});

it("the drawer opens with the Files button (showTree is not toggled), and closes on Esc, a scrim click and a file opened from it", async () => {
  const props = await show({ openPath: "/p/a.ts" });
  await resize(500);
  const button = q<HTMLButtonElement>("[data-testid=toggle-tree]")!;
  expect(button.getAttribute("aria-expanded")).toBe("false");
  button.click(); await settle();
  expect(props.onToggleTree).not.toHaveBeenCalled();
  const drawer = q("[data-testid=file-tree-drawer]")!;
  expect(drawer.getAttribute("aria-label")).toBe("File tree");
  expect(drawer.querySelector("nav#file-tree")).not.toBeNull();
  expect(button.getAttribute("aria-expanded")).toBe("true");
  // Focus moves into the tree, and Esc closes the drawer and returns it to the Files button.
  await flush();
  expect(drawer.contains(document.activeElement)).toBe(true);
  const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(esc); await settle();
  expect(esc.defaultPrevented).toBe(true);
  expect(drawerOpen()).toBe(false);
  expect(document.activeElement).toBe(button);
  // The scrim closes it.
  button.click(); await settle();
  q<HTMLElement>("[data-testid=file-tree-scrim]")!.click(); await settle();
  expect(drawerOpen()).toBe(false);
  // A file opened from it closes it and shows in the editor.
  button.click(); await settle();
  await flush();
  q<HTMLElement>("[role=treeitem][data-path='/p/b.ts']")!.click(); await settle();
  await flush();
  expect(drawerOpen()).toBe(false);
  expect(q("[data-testid=editor-tab][aria-selected=true]")!.textContent).toContain("b.ts");
});

it("Ctrl+\\ (the app flips showTree) toggles the drawer, and the kept beside setting is flipped back", async () => {
  let flip = () => {};
  let appShowTree = () => true; // the app's state: what its last render would have handed the panel
  function App() {
    let showTree = $state(true);
    const toggle = () => (showTree = !showTree);
    flip = toggle;
    appShowTree = () => showTree;
    return h(FilesPanel, { client: fakeClient(), status: "connected", cwd: "/p", onSend: () => {}, get showTree() { return showTree; }, get onToggleTree() { return toggle; }, openPath: "/p/a.ts" });
  }
  root.render(App()); await settle();
  await flush();
  await resize(400);
  expect(drawerOpen()).toBe(false);
  await flip(); await settle();
  await flush();
  expect(drawerOpen()).toBe(true);
  expect(appShowTree()).toBe(true);
  await flip(); await settle();
  await flush();
  expect(drawerOpen()).toBe(false);
  expect(appShowTree()).toBe(true);
  // Wide again: the kept setting still shows the tree.
  await resize(900);
  expect(q("nav#file-tree")).not.toBeNull();
});

it("a breadcrumb folder opens the drawer in the drawer layout and reveals the folder", async () => {
  await show({ openPath: "/p/sub/c.ts", showTree: true });
  await resize(480);
  expect(drawerOpen()).toBe(false);
  const crumb = [...el.querySelectorAll<HTMLButtonElement>("nav[aria-label=Breadcrumb] button")].find((b) => b.textContent === "sub")!;
  crumb.click(); await settle();
  await flush();
  await (new Promise<void>((r) => requestAnimationFrame(() => r()))); await settle();
  await flush();
  expect(drawerOpen()).toBe(true);
  expect(q("[role=treeitem][data-path='/p/sub']")!.getAttribute("aria-expanded")).toBe("true");
});

it("widening past 672px and narrowing again leaves the drawer closed and the focus alone", async () => {
  await show({ openPath: "/p/a.ts" });
  await resize(480);
  q<HTMLButtonElement>("[data-testid=toggle-tree]")!.click(); await settle();
  await flush();
  expect(drawerOpen()).toBe(true);
  await resize(800);
  const cm = q<HTMLElement>(".cm-content")!;
  cm.focus();
  await resize(480);
  await flush();
  expect(drawerOpen()).toBe(false);
  expect(document.activeElement).toBe(cm);
});

it("the tree keeps its folders across closing and opening the drawer", async () => {
  await show({ openPath: "/p/a.ts" });
  await resize(480);
  const button = q<HTMLButtonElement>("[data-testid=toggle-tree]")!;
  button.click(); await settle();
  await flush();
  q<HTMLElement>("[role=treeitem][data-path='/p/sub']")!.click(); await settle();
  await flush();
  expect(q("[role=treeitem][data-path='/p/sub/c.ts']")).not.toBeNull();
  button.click(); await settle();
  expect(drawerOpen()).toBe(false);
  button.click(); await settle();
  await flush();
  expect(q("[role=treeitem][data-path='/p/sub/c.ts']")).not.toBeNull();
});

it("while the drawer is open the editor column is inert, so Tab cannot go behind the scrim", async () => {
  await show({ openPath: "/p/a.ts" });
  await resize(480);
  const button = q<HTMLButtonElement>("[data-testid=toggle-tree]")!;
  button.click(); await settle();
  await flush();
  expect(q("[data-testid=code-editor]")!.closest("[inert]")).not.toBeNull();
  button.click(); await settle();
  expect(q("[data-testid=code-editor]")!.closest("[inert]")).toBeNull();
});

it("with no file open the tree fills the panel in both layouts, and a file opens the drawer closed", async () => {
  await show();
  await resize(800);
  expect(q("nav#file-tree")!.className).toContain("flex-1");
  await resize(400);
  expect(panel().dataset.layout).toBe("drawer");
  expect(q("nav#file-tree")!.className).toContain("flex-1");
  expect(q("[data-testid=file-tree-drawer]")).toBeNull();
  expect(q("[data-testid=file-tree-scrim]")).toBeNull();
});

it("the beside tree column resizes with the drag handle and remembers its width", async () => {
  await show({ openPath: "/p/a.ts" });
  await resize(900);
  const sep = q("[data-testid=files-tree-resizer]")!;
  expect(sep.getAttribute("role")).toBe("separator");
  sep.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })); await settle();
  expect(Number(localStorage.getItem("claude-ui.filesTreeWidth"))).toBeGreaterThan(160);
});

it("path header: the breadcrumb, then Pop out in the Files tab; Open in editor (not Pop out) in the dialog, only inside cwd; 44px below md", async () => {
  await show({ openPath: "/p/src/a.ts", onPopOut: () => {}, onOpenInFiles: () => {} });
  const header = q("[data-testid=file-path-header]")!;
  expect(header.className).toMatch(/\bmin-h-10\b/);
  const pos = header.querySelector("nav[aria-label=Breadcrumb]")!.compareDocumentPosition(header.querySelector("[data-testid=files-popout]")!);
  expect(pos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(header.querySelector("[data-testid=open-in-editor]")).toBeNull();
  expect(header.querySelector("[data-testid=files-popout]")!.className).toContain("max-md:size-11");
  expect(header.querySelector("[data-testid=send-selection]")).toBeNull();
  for (const id of ["editor-save"]) expect(header.querySelector(`[data-testid=${id}]`)!.className, id).toContain("max-md:h-11");
  await show({ surface: "dialog", openPath: "/p/a.ts", onOpenInFiles: () => {} });
  const dialogHeader = q("[data-testid=file-path-header]")!;
  expect(dialogHeader.querySelector("[data-testid=open-in-editor]")).not.toBeNull();
  expect(dialogHeader.querySelector("[data-testid=files-popout]")).toBeNull();
  expect(dialogHeader.querySelector("[data-testid=open-in-editor]")!.className).toContain("max-md:h-11");
});

it("the conflict bar's buttons are 44px targets below md", async () => {
  let changed = (_: { path: string }) => {};
  let disk = "one";
  const client = {
    request: vi.fn(async (m: { type: string }) => (m.type === "fs.list" ? { entries: [] } : m.type === "fs.read" ? { content: disk, mtime: disk === "one" ? 1 : 2 } : {})),
    onFsChanged: (f: typeof changed) => ((changed = f), () => {}),
  } as unknown as ReturnType<typeof connect>;
  await show({ client, openPath: "/p/a.ts" });
  const { EditorView } = await import("@codemirror/view");
  const view = EditorView.findFromDOM(q(".cm-editor")!)!;
  await view.dispatch({ changes: { from: 0, insert: "x" } }); await settle();
  disk = "changed";
  await changed({ path: "/p/a.ts" }); await settle();
  await flush();
  const bar = q("[data-testid=editor-conflict]")!;
  const buttons = [...bar.querySelectorAll("button")];
  expect(buttons).toHaveLength(2);
  for (const b of buttons) expect(b.className, b.textContent!).toContain("max-md:h-11");
});

it("tab bar: a file icon, the active tab selected, a close button of 44px below md", async () => {
  await show({ openPath: "/p/a.ts" });
  const bar = q("[role=tablist]")!;
  expect(bar.className).toContain("overflow-x-auto");
  const tab = q("[data-testid=editor-tab]")!;
  expect(tab.getAttribute("aria-selected")).toBe("true");
  expect(tab.querySelector("svg, img")).not.toBeNull();
  const close = q("[aria-label='Close a.ts']")!;
  expect(close.className).toContain("max-md:size-11");
  expect(close.className).toContain("pointer-coarse:size-11");
  expect(tab.querySelector("button")!.className).toContain("max-md:min-h-11");
  expect(tab.querySelector("button")!.className).toContain("max-md:min-w-11");
});
