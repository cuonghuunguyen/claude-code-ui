// @module-tag user-visible
// Ported from packages/web/src/files-panel-tab.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-399: a file as a main-area tab, its entry points in the Files panel, and the FileTab body.
import { act, collapse, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, it, vi } from "vitest";
import type { connect } from "@web/client.ts";
import { createEditorStore } from "@web/editor-store.ts";
import FilesPanel from "./files-panel.svelte";
import FileTab from "./files-panel-file-tab.svelte";

// CodeMirror measures text on an animation frame; jsdom has no Range geometry.
const rangeProto = Range.prototype as { getClientRects?: () => unknown };
rangeProto.getClientRects ??= () => Object.assign([], { item: () => null });
const FILES: Record<string, string> = { "/p/a.ts": "a", "/p/b.md": "# b", "/o/x.ts": "x", "/p/a.html": "<p>a</p>", "/p/b.htm": "<p>b</p>" };
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

function setup() {
  const request = vi.fn(async (m: { type: string; path?: string }) => {
    if (m.type === "fs.list") return { entries: [{ name: "a.ts", path: "/p/a.ts", isDir: false }] };
    if (m.type === "fs.read") return { content: FILES[m.path!] ?? "", mtime: 1 };
    if (m.type === "fs.htmlPreview") return { url: `/artifact/${"a".repeat(32)}/${m.path!.split("/").pop()}?v=1`, size: 1, mtime: 1 };
    return {};
  });
  const client = { request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>;
  const store = createEditorStore(() => client);
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  return { client, store, el, request };
}
const q = (el: Element, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

it("an item tab is not an editor tab of Files, in the panel or the dialog; Files' other tabs show", async () => {
  const { client, store, el } = setup();
  await store.open("/p/a.ts", { cwd: "/p", preview: false });
  await store.open("/p/b.md", { cwd: "/p", preview: false, item: true });
  for (const surface of ["panel", "dialog"] as const) {
    root!.render(FilesPanel, { client: client, status: "connected", cwd: "/p", editors: store, surface: surface, onSend: () => {}, showTree: true, onToggleTree: () => {} }); await settle();
    expect([...el.querySelectorAll("[data-testid=editor-tab]")].map((t) => t.getAttribute("title"))).toEqual(["/p/a.ts"]);
  }
});

it("the header's Open in tab calls onOpenTab with the shown file; without the prop there is no button", async () => {
  const { client, store, el } = setup();
  await store.open("/p/a.ts", { cwd: "/p", preview: false });
  const onOpenTab = vi.fn();
  const draw = (tab?: (p: string) => void) => act(async () => root!.render(FilesPanel, { client: client, status: "connected", cwd: "/p", editors: store, onOpenTab: tab, onSend: () => {}, showTree: true, onToggleTree: () => {} }));
  await draw();
  expect(q(el, "open-in-tab")).toBeNull();
  await draw(onOpenTab);
  q(el, "open-in-tab")!.click(); await settle();
  expect(onOpenTab).toHaveBeenCalledWith("/p/a.ts");
});

it("the editor tab's context menu: Open in tab, Close, Copy path, Copy relative path; a middle click still closes", async () => {
  const { client, store, el } = setup();
  await store.open("/p/a.ts", { cwd: "/p", preview: false });
  const onOpenTab = vi.fn();
  const onCopy = vi.fn();
  root!.render(FilesPanel, { client: client, status: "connected", cwd: "/p", editors: store, onOpenTab: onOpenTab, onCopy: onCopy, onSend: () => {}, showTree: true, onToggleTree: () => {} }); await settle();
  const open = async () => {
    const tab = q(el, "editor-tab")!;
    tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settle();
    return [...document.querySelectorAll<HTMLElement>('[data-testid="editor-tab-menu"] [role=menuitem]')];
  };
  const items = await open();
  expect(items.map((i) => i.textContent)).toEqual(["Open in tab", "Close", "Copy path", "Copy relative path"]);
  items[2]!.click(); await settle();
  expect(onCopy).toHaveBeenCalledWith("/p/a.ts", "path");
  const again = await open();
  again[3]!.click(); await settle();
  expect(onCopy).toHaveBeenLastCalledWith("a.ts", "relative path");
  const third = await open();
  third[0]!.click(); await settle();
  expect(onOpenTab).toHaveBeenCalledWith("/p/a.ts");
  el.querySelector<HTMLElement>("[data-testid=editor-tab] button")!.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 })); await settle();
  expect(q(el, "editor-tab")).toBeNull();
});

it("the tree's file menu has Open in tab and a middle click on a file row opens a tab", async () => {
  const { client, store, el } = setup();
  const onOpenTab = vi.fn();
  root!.render(FilesPanel, { client: client, status: "connected", cwd: "/p", editors: store, onOpenTab: onOpenTab, onSend: () => {}, showTree: true, onToggleTree: () => {} }); await settle();
  const row = () => el.querySelector<HTMLElement>('[data-testid="tree-entry"][data-path="/p/a.ts"]')!;
  row().dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 })); await settle();
  expect(onOpenTab).toHaveBeenCalledWith("/p/a.ts");
  row().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settle();
  const item = document.querySelector<HTMLElement>('[data-testid="tree-menu-openTab"]')!;
  expect(collapse(item.textContent)).toBe("Open in tab");
  item.click(); await settle();
  expect(onOpenTab).toHaveBeenCalledTimes(2);
});

it("opening a path that is a file tab already calls onItem and adds no Files tab", async () => {
  const { client, store, el } = setup();
  await store.open("/p/a.ts", { cwd: "/p", preview: false, item: true });
  const onItem = vi.fn();
  root!.render(FilesPanel, { client: client, status: "connected", cwd: "/p", editors: store, onItem: onItem, openPath: "/p/a.ts", onOpened: () => {}, onSend: () => {}, showTree: true, onToggleTree: () => {} }); await settle();
  expect(onItem).toHaveBeenCalledWith("/p/a.ts");
  expect(el.querySelectorAll("[data-testid=editor-tab]")).toHaveLength(0);
});

it("FileTab reads the file when the store has none (reload), shows its editor and Move to Files", async () => {
  const { client, store, el, request } = setup();
  const onMoveToFiles = vi.fn();
  root!.render(FileTab, { store: store, client: client, path: "/p/a.ts", cwd: "/p", onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: onMoveToFiles, onFocusTab: () => {} }); await settle();
  expect(request).toHaveBeenCalledWith({ type: "fs.read", path: "/p/a.ts" });
  expect(store.get().tabs["/p/a.ts"]).toMatchObject({ item: true });
  expect(store.get().tabs["/p/a.ts"]!.preview).toBeUndefined();
  expect(q(el, "code-editor")).not.toBeNull();
  q(el, "file-tab-to-files")!.click(); await settle();
  expect(onMoveToFiles).toHaveBeenCalledWith("/p/a.ts");
});

it("FileTab of a loaded tab does not read again; a new focusKey calls onFocusTab without a fine pointer", async () => {
  const { client, store, request } = setup();
  await store.open("/p/a.ts", { cwd: "/p", item: true });
  request.mockClear();
  const onFocusTab = vi.fn();
  const draw = (focusKey: number) => act(async () => root!.render(FileTab, { store: store, client: client, path: "/p/a.ts", cwd: "/p", focusKey: focusKey, onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: () => {}, onFocusTab: onFocusTab }));
  await draw(0);
  expect(request).not.toHaveBeenCalled();
  expect(onFocusTab).not.toHaveBeenCalled();
  await draw(1);
  expect(onFocusTab).toHaveBeenCalledTimes(1);
});

it("a file that cannot be read shows the read error in its FileTab instead of an empty tab", async () => {
  const { el } = setup();
  const request = vi.fn(async () => {
    throw Object.assign(new Error("No such file"), { code: "not_found" });
  });
  const c2 = { request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>;
  const s2 = createEditorStore(() => c2);
  root!.render(FileTab, { store: s2, client: c2, path: "/p/gone.ts", cwd: "/p", onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: () => {}, onFocusTab: () => {} }); await settle();
  expect(q(el, "file-tab-loading")!.textContent).toBe("No such file");
  expect(s2.get().tabs["/p/gone.ts"]).toBeUndefined();
});

it("revealPath reveals once and tells the app (onRevealed) so a later mount does not reveal it again", async () => {
  const { client, store } = setup();
  const onRevealed = vi.fn();
  const draw = (seq: number) => act(async () => root!.render(FilesPanel, { client: client, status: "connected", cwd: "/p", editors: store, revealPath: { path: "/p/a.ts", seq }, onRevealed: onRevealed, onSend: () => {}, showTree: true, onToggleTree: () => {} }));
  await draw(1);
  expect(onRevealed).toHaveBeenCalledTimes(1);
  await draw(1);
  expect(onRevealed).toHaveBeenCalledTimes(1);
});

it("a FileTab whose store tab is a Files tab again (Reopen after Move to Files) makes it an item", async () => {
  const { client, store } = setup();
  await store.open("/p/a.ts", { cwd: "/p", preview: false });
  root!.render(FileTab, { store: store, client: client, path: "/p/a.ts", cwd: "/p", onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: () => {}, onFocusTab: () => {} }); await settle();
  expect(store.get().tabs["/p/a.ts"]!.item).toBe(true);
});

it("a file tab restored with a saved draft shows the draft, dirty, and does not re-read it clean (GH-366)", async () => {
  const { client, el, request } = setup();
  const store = createEditorStore(() => client, { load: () => ({ tabs: [{ path: "/p/a.ts", item: true }], recent: [], drafts: { "/p/a.ts": { draft: "mine", mtime: 1 } } }), write: () => {} });
  root!.render(FileTab, { store: store, client: client, path: "/p/a.ts", cwd: "/p", onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: () => {}, onFocusTab: () => {} }); await settle();
  expect(store.get().tabs["/p/a.ts"]).toMatchObject({ disk: "a", draft: "mine", item: true });
  expect(el.textContent).toContain("mine");
  expect(request.mock.calls.filter(([m]) => m.type === "fs.read")).toHaveLength(1);
});

it("GH-504 a new focusKey keeps claiming the editor focus until focus sticks and the closing modal dialog is gone", async () => {
  const { client, store, el } = setup();
  await store.open("/p/a.ts", { cwd: "/p", item: true });
  window.matchMedia = ((q: string) => ({ matches: q.includes("fine"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  const real = EditorView.prototype.focus;
  let ignored = 3;
  const spy = vi.spyOn(EditorView.prototype, "focus").mockImplementation(function (this: EditorView) {
    if (ignored-- > 0) return;
    real.call(this);
  });
  const modal = document.createElement("div");
  modal.setAttribute("aria-modal", "true");
  document.body.append(modal);
  // The modal's focus trap pulls the focus away once, then the modal unmounts.
  setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 60);
  setTimeout(() => modal.remove(), 120);
  root!.render(FileTab, { store: store, client: client, path: "/p/a.ts", cwd: "/p", focusKey: 1, onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: () => {}, onFocusTab: () => {} }); await settle();
  await ((await new Promise((r) => setTimeout(r, 300)))); await settle();
  expect(document.activeElement).toBe(el.querySelector(".cm-content"));
  spy.mockRestore();
});

it("an HTML file tab has Source and Preview (Source by default); only .html/.htm; the choice is per tab (GH-1020)", async () => {
  const { client, store, el, request } = setup();
  const draw = (path: string) => act(async () => root!.render(FileTab, { store: store, client: client, path: path, cwd: "/p", onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: () => {}, onFocusTab: () => {} }));
  const pressed = (id: string) => q(el, id)!.getAttribute("aria-pressed");
  for (const p of ["/p/a.ts", "/p/a.html", "/p/b.htm"]) await store.open(p, { cwd: "/p", preview: false, item: true });
  await draw("/p/a.ts");
  expect(q(el, "html-view-preview")).toBeNull();
  await draw("/p/a.html");
  expect([pressed("html-view-source"), pressed("html-view-preview")]).toEqual(["true", "false"]);
  expect(el.querySelector("iframe")).toBeNull();
  expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ type: "fs.htmlPreview" }));
  q(el, "html-view-preview")!.click(); await settle();
  expect(pressed("html-view-preview")).toBe("true");
  expect(request).toHaveBeenCalledWith({ type: "fs.htmlPreview", path: "/p/a.html", cwd: "/p" });
  expect(el.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts");
  expect(el.querySelector(".cm-editor")?.closest(".hidden")).not.toBeNull(); // the editor stays mounted
  await draw("/p/b.htm");
  expect(pressed("html-view-source")).toBe("true");
  expect(el.querySelector("iframe")).toBeNull();
  await draw("/p/a.html");
  expect(pressed("html-view-preview")).toBe("true");
  expect(store.get().tabs["/p/a.html"]?.htmlView).toBe("preview");
  expect(store.get().tabs["/p/b.htm"]?.htmlView).toBeUndefined();
});

it("the HTML preview shows the saved file: an unsaved edit is said so (GH-1020)", async () => {
  const { client, store, el } = setup();
  await store.open("/p/a.html", { cwd: "/p", preview: false, item: true });
  store.setHtmlView("/p/a.html", "preview");
  root!.render(FileTab, { store: store, client: client, path: "/p/a.html", cwd: "/p", onSend: () => {}, onFolder: () => {}, onLink: () => {}, onMoveToFiles: () => {}, onFocusTab: () => {} }); await settle();
  expect(el.textContent).not.toContain("Preview shows the saved file");
  await store.update("/p/a.html", (t) => ({ ...t, draft: "<p>edited</p>" })); await settle();
  expect(el.textContent).toContain("Preview shows the saved file. Save to see your edits.");
});

it("a standalone FileTab (GH-1112): no session actions, a read-only editor with its badge and no Save, the full path as plain text", async () => {
  const { client, store, el } = setup();
  root!.render(FileTab, { store: store, client: client, path: "/o/x.ts", cwd: "/o", onLink: () => {}, onFocusTab: () => {}, standalone: true, readOnly: true }); await settle();
  await act(async () => {});
  expect(q(el, "file-tab-to-files")).toBeNull();
  expect(q(el, "editor-read-only")?.textContent).toBe("Read-only");
  expect(q(el, "editor-save")).toBeNull();
  expect(store.get().tabs["/o/x.ts"]?.readOnly).toBe(true);
  expect(EditorView.findFromDOM(el.querySelector<HTMLElement>(".cm-editor")!)!.state.readOnly).toBe(true);
  expect(el.querySelector("[data-testid=file-path-header] nav")?.getAttribute("title")).toBe("/o/x.ts");
  expect(el.querySelector("[data-testid=file-path-header] button")).toBeNull();
});
