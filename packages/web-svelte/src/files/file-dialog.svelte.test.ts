// @module-tag user-visible
// Ported from packages/web/src/file-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, h as hx, settle } from "@/lib/test-root.svelte.ts";
import { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { afterEach, expect, it, vi } from "vitest";
import type { connect } from "@web/client.ts";
import { createEditorStore } from "@web/editor-store.ts";
import FileDialog from "./file-dialog.svelte";
import FilesPanel from "./files-panel.svelte";

Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
// No layout in jsdom: the selection menu's anchor is the line box at the selection head.
EditorView.prototype.coordsAtPos = () => ({ left: 10, right: 60, top: 100, bottom: 116 });
window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as never;

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => {
  act(() => root.render(null));
  localStorage.clear();
});

const lines = (n: number) => Array.from({ length: n }, (_, i) => `l${i + 1}`).join("\n");
type Req = { type: string; path?: string };
const files: Record<string, string> = { "/p/a.ts": lines(50), "/p/b.ts": "bee", "/o/out.ts": "outside" };
function fakeClient(handler?: (m: Req) => unknown) {
  const request = vi.fn(async (m: Req) => {
    const h = handler?.(m);
    if (h !== undefined) return h;
    if (m.type === "fs.list") return { entries: [] };
    if (m.type === "fs.read") return { content: files[m.path!] ?? "", mtime: 1 };
    return {};
  });
  return Object.assign({ request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>, { calls: request });
}

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const q = <T extends Element = HTMLElement>(sel: string, within: ParentNode = document) => within.querySelector<T>(sel);
const qa = (sel: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLElement>(sel)];
const click = (sel: string | HTMLElement) => act(async () => ((typeof sel === "string" ? q(sel)! : sel).click(), undefined));
const dlg = () => q("[data-testid=file-dialog]");

/** The Files tab and the file dialog on one store, as App wires them. */
function Harness(p: { client: ReturnType<typeof fakeClient>; store: ReturnType<typeof createEditorStore>; onSend?: (m: string) => void; onOpenInFiles?: () => void; onOpenTab?: (path: string) => void; startOpen?: boolean }) {
  let open = $state(!!p.startOpen); const setOpen = (next: any | ((prev: any) => any)) => (open = typeof next === "function" ? (next as (prev: any) => any)(open) : next);
  let opener = $state<HTMLElement | null>(null); const setOpener = (next: HTMLElement | null | ((prev: HTMLElement | null) => HTMLElement | null)) => (opener = typeof next === "function" ? (next as (prev: HTMLElement | null) => HTMLElement | null)(opener) : next);
  return (
    undefined /* TODO(codemod): JSX fragment <>
      <div data-testid="side">
        <FilesPanel client={p.client} status=" */
  );
}
const side = () => q("[data-testid=side]")!;
const tabTexts = (within: ParentNode) => qa("[data-testid=editor-tab] > button:first-child", within).map((t) => t.textContent);
const tabButton = (within: ParentNode, n: number) => qa("[data-testid=editor-tab] > button:first-child", within)[n]!;
const cmView = (within: ParentNode) => EditorView.findFromDOM(q(".cm-editor", within)!)!;
const type = (within: ParentNode, text: string) => act(async () => cmView(within).dispatch({ changes: { from: 0, insert: text } }));

async function setup(extra: Partial<Parameters<typeof Harness>[0]> = {}) {
  const client = fakeClient();
  const store = createEditorStore(() => client);
  root.render(Harness({ client: client, store: store, ...extra })); await settle();
  await flush();
  return { client, store };
}
const openTab = async (store: ReturnType<typeof createEditorStore>, path: string, o: { line?: number; outside?: boolean; preview?: boolean } = {}) => {
  await ((await store.open(path, { cwd: "/p", preview: false, ...o }))); await settle();
  await flush();
};

it("Pop out keeps open tabs and unsaved edits: the dialog lists the same tabs, ● on the dirty one, its editor shows the draft", async () => {
  const { store } = await setup();
  await openTab(store, "/p/b.ts");
  await openTab(store, "/p/a.ts");
  await type(side(), "DRAFT ");
  expect(tabTexts(side())).toEqual(["b.ts", "a.ts ●"]);
  await click("[data-testid=files-popout]");
  await flush();
  expect(dlg()).not.toBeNull();
  expect(tabTexts(dlg()!)).toEqual(["b.ts", "a.ts ●"]);
  expect(q(".cm-content", dlg()!)!.textContent).toContain("DRAFT l1");
});

it("the panel shows no editor while the dialog is open, and the dialog's edit is in the panel's editor after close", async () => {
  const { store } = await setup();
  await openTab(store, "/p/a.ts");
  expect(qa("[data-testid=code-editor]")).toHaveLength(1);
  await click("[data-testid=files-popout]");
  await flush();
  expect(qa("[data-testid=code-editor]")).toHaveLength(1);
  expect(q("[data-testid=code-editor]", side())).toBeNull();
  expect(q("[data-testid=files-suspended]", side())).not.toBeNull();
  await type(dlg()!, "FROM-DIALOG ");
  await click("[data-testid=viewer-close]");
  await flush();
  expect(q(".cm-content", side())!.textContent).toContain("FROM-DIALOG l1");
});

it("cursor and undo history survive the switch", async () => {
  const { store } = await setup();
  await openTab(store, "/p/a.ts");
  const before = cmView(side());
  await before.dispatch({ selection: { anchor: before.state.doc.line(3).from } }); await settle();
  await cmView(side()).dispatch({ changes: { from: cmView(side()).state.doc.line(3).from, insert: "x" } }); await settle();
  const head = cmView(side()).state.selection.main.head;
  await click("[data-testid=files-popout]");
  await flush();
  const inDialog = cmView(dlg()!);
  expect(inDialog.state.selection.main.head).toBe(head);
  const { undo } = await import("@codemirror/commands");
  await undo(inDialog); await settle();
  expect(inDialog.state.doc.line(3).text).toBe("l3");
});

it("Open in editor shows only for a file inside cwd and calls onOpenInFiles; a file outside cwd is a tab in the dialog, not in the Files tab", async () => {
  const onOpenInFiles = vi.fn();
  const { store } = await setup({ onOpenInFiles });
  await openTab(store, "/p/a.ts");
  await openTab(store, "/o/out.ts", { outside: true });
  expect(tabTexts(side())).toEqual(["a.ts"]);
  expect(q("[data-testid=open-in-editor]", side())).toBeNull();
  await click("[data-testid=files-popout]");
  await flush();
  expect(tabTexts(dlg()!)).toEqual(["a.ts", "out.ts"]);
  expect(q("[data-testid=files-popout]", dlg()!)).toBeNull();
  await click(tabButton(dlg()!, 1));
  await flush();
  expect(q("[data-testid=open-in-editor]", dlg()!)).toBeNull();
  await click(tabButton(dlg()!, 0));
  await click("[data-testid=open-in-editor]");
  expect(onOpenInFiles).toHaveBeenCalledOnce();
  expect(dlg()).toBeNull();
});

const pointer = (fine: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: fine && query.includes("pointer: fine"), media: query, addEventListener() {}, removeEventListener() {} })) as never;
};

it("after Pop out with a mouse the keyboard focus is in the dialog's editor, so Ctrl+Z works without a click", async () => {
  pointer(true);
  try {
    const { store } = await setup();
    await openTab(store, "/p/a.ts");
    q<HTMLElement>("[data-testid=files-popout]")!.focus();
    await click("[data-testid=files-popout]");
    await flush();
    await vi.waitFor(() => expect(document.activeElement).toBe(cmView(dlg()!).contentDOM));
  } finally {
    pointer(false);
  }
});

it("on touch Pop out leaves the editor unfocused (the soft keyboard stays closed), and a dialog not opened by Pop out does not take the editor", async () => {
  const { store } = await setup();
  await openTab(store, "/p/a.ts");
  q<HTMLElement>("[data-testid=files-popout]")!.focus();
  await click("[data-testid=files-popout]");
  await flush();
  // Base UI moves the initial focus in a later frame (as the mouse case above waits for).
  await vi.waitFor(() => expect(dlg()!.contains(document.activeElement)).toBe(true));
  expect(document.activeElement).not.toBe(cmView(dlg()!).contentDOM);
  root.render(null); await settle();
  pointer(true);
  try {
    // A Read card or file link: the dialog opens with no Pop out button as its opener.
    const other = await setup({ startOpen: true });
    await openTab(other.store, "/p/b.ts");
    await flush();
    expect(document.activeElement).not.toBe(cmView(dlg()!).contentDOM);
  } finally {
    pointer(false);
  }
});

it("opening at a line puts the cursor on it in the dialog", async () => {
  const { store } = await setup();
  await openTab(store, "/p/a.ts", { line: 40 });
  await click("[data-testid=files-popout]");
  await flush();
  const v = cmView(dlg()!);
  expect(v.state.selection.main.head).toBe(v.state.doc.line(40).from);
});

it("a media file opens in the media viewer; a binary file shows its notice", async () => {
  const client = fakeClient((m) => {
    if (m.type === "fs.media") return { url: "/media/x/p.png", mime: "image/png", size: 3, mtime: 1 };
    if (m.type === "fs.read" && m.path === "/p/a.bin") throw Object.assign(new Error("binary"), { code: "binary", size: 2048 });
    return undefined;
  });
  const store = createEditorStore(() => client);
  root.render(Harness({ client: client, store: store, startOpen: true })); await settle();
  await openTab(store, "/p/p.png");
  expect(q<HTMLImageElement>("[data-testid=media-image]", dlg()!)!.getAttribute("src")).toMatch(/\/media\/x\/p\.png$/);
  expect(client.calls.mock.calls.some(([m]) => m.type === "fs.read")).toBe(false);
  expect(q("[data-testid=open-in-editor]", dlg()!)).not.toBeNull();
  await openTab(store, "/p/a.bin");
  expect(q("[data-testid=file-notice]", dlg()!)!.textContent).toContain("Binary file, not shown (2 KB)");
});

it("Esc handled by the search panel does not close the dialog; a second Esc does", async () => {
  const { store } = await setup({ startOpen: true });
  await openTab(store, "/p/a.ts");
  const v = cmView(dlg()!);
  await openSearchPanel(v); await settle();
  const esc = (target: Element) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  await esc(q(".cm-search input", dlg()!)!);
  expect(dlg()).not.toBeNull();
  expect(q(".cm-search", dlg()!)).toBeNull();
  await esc(v.contentDOM);
  await vi.waitFor(() => expect(dlg()).toBeNull());
});

it("focus returns to the opener on close", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  const client = fakeClient();
  const store = createEditorStore(() => client);
  const Wrapper = () => {
    let open = $state(true); const setOpen = (next: any | ((prev: any) => any)) => (open = typeof next === "function" ? (next as (prev: any) => any)(open) : next);
    return hx(FileDialog, { get open() { return open; }, opener: opener, client: client, status: "connected", cwd: "/p", store: store, get onClose() { return () => setOpen(false); }, onSend: () => {}, onOpenInFiles: () => {} });
  };
  root.render(Wrapper({})); await settle();
  await flush();
  await click("[data-testid=viewer-close]");
  await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  opener.remove();
});

const menuBtn = (id: "add" | "quote") => q<HTMLButtonElement>(`[data-testid=selection-menu-${id}]`);
/** Selects lines 2-3 of the 50 lines "l1\nl2…" in the editor of `within` and waits for the menu's 150 ms. */
const selectLines23 = async (within: ParentNode) => {
  await cmView(within).dispatch({ selection: { anchor: 3, head: 8 } }); await settle();
  await ((await new Promise((r) => setTimeout(r, 200)))); await settle();
};

it("the editor has no Send selection button; a selection shows Add to chat and Quote, an empty one nothing", async () => {
  const { store } = await setup({ startOpen: true });
  await openTab(store, "/p/a.ts");
  expect(q("[data-testid=send-selection]")).toBeNull();
  expect(menuBtn("add")).toBeNull();
  await selectLines23(dlg()!);
  expect(q("[data-testid=selection-menu]")!.textContent).toBe("Add to chatQuote");
  await cmView(dlg()!).dispatch({ selection: { anchor: 3 } }); await settle();
  expect(menuBtn("add")).toBeNull();
});

it("Escape hides the menu; selecting the same range again shows it again", async () => {
  const { store } = await setup({ startOpen: true });
  await openTab(store, "/p/a.ts");
  await selectLines23(dlg()!);
  expect(menuBtn("add")).not.toBeNull();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
  expect(menuBtn("add")).toBeNull();
  await selectLines23(dlg()!);
  expect(menuBtn("add")).not.toBeNull();
});

it("a file in the dialog: Add to chat hands @path#lines to onSend and closes the dialog; the drafts stay in the store", async () => {
  const onSend = vi.fn();
  const { store } = await setup({ startOpen: true, onSend });
  await openTab(store, "/p/a.ts");
  await selectLines23(dlg()!);
  await click(menuBtn("add")!);
  expect(onSend).toHaveBeenCalledWith("@a.ts#L2-3");
  await vi.waitFor(() => expect(dlg()).toBeNull());
  expect(store.get().tabs["/p/a.ts"]).toBeDefined();
});

it("Quote hands the selected text as a fenced blockquote to onSend", async () => {
  const onSend = vi.fn();
  const { store } = await setup({ startOpen: true, onSend });
  await openTab(store, "/p/a.ts");
  await selectLines23(dlg()!);
  await click(menuBtn("quote")!);
  expect(onSend).toHaveBeenCalledWith("> ```\n> l2\n> l3\n> ```\n\n");
});

it("Alt+K with an empty selection hands the file mention to onSend", async () => {
  const onSend = vi.fn();
  const { store } = await setup({ startOpen: true, onSend });
  await openTab(store, "/p/a.ts");
  cmView(dlg()!).contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "k", altKey: true, bubbles: true, cancelable: true })); await settle();
  expect(onSend).toHaveBeenCalledWith("@a.ts");
});

it("opened with Pop out, Esc and Close return focus to the Pop out button, which the Files tab recreates while the dialog is open", async () => {
  const { store } = await setup();
  await openTab(store, "/p/a.ts");
  for (const close of ["esc", "x"]) {
    const popOut = q<HTMLButtonElement>("[data-testid=files-popout]", side())!;
    popOut.focus();
    await click(popOut);
    await flush();
    expect(popOut.isConnected).toBe(false);
    if (close === "x") await click("[data-testid=viewer-close]");
    else { cmView(dlg()!).contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle(); }
    await vi.waitFor(() => expect(dlg()).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(q("[data-testid=files-popout]", side())));
  }
});

it("a Read card for a file already open from another project's Files tab shows it in the dialog, at the line", async () => {
  const { store } = await setup({ startOpen: true });
  await openTab(store, "/o/out.ts", { preview: false }); // opened without the flag, as project B's Files tab would
  await openTab(store, "/p/a.ts");
  await ((await store.open("/o/out.ts", { cwd: "/p", outside: true, line: 1 }))); await settle();
  await flush();
  expect(store.get().tabs["/o/out.ts"]!.outside).toBe(true);
  expect(q(".cm-content", dlg()!)!.textContent).toContain("outside");
});

it("the restored editor scrolls its cursor into view", async () => {
  const { store } = await setup();
  await openTab(store, "/p/a.ts");
  const v = cmView(side());
  const head = v.state.doc.line(40).from;
  await v.dispatch({ selection: { anchor: head } }); await settle();
  const spy = vi.spyOn(EditorView.prototype, "dispatch");
  await click("[data-testid=files-popout]");
  await flush();
  const effects = spy.mock.calls.flatMap((c) => ((c[0] as { effects?: unknown })?.effects ? [(c[0] as { effects: unknown }).effects].flat() : [])) as { value?: { range?: { head: number } } }[];
  spy.mockRestore();
  expect(effects.some((e) => e.value?.range?.head === head)).toBe(true);
});

it("GH-399 the dialog's Open in tab shows for a file inside cwd, next to Open in editor, and calls onOpenTab", async () => {
  const onOpenTab = vi.fn();
  const { store } = await setup({ onOpenTab });
  await openTab(store, "/p/a.ts");
  await openTab(store, "/o/out.ts", { outside: true });
  await click("[data-testid=files-popout]");
  await flush();
  await click(tabButton(dlg()!, 1));
  expect(q("[data-testid=open-in-tab]", dlg()!)).toBeNull();
  await click(tabButton(dlg()!, 0));
  await click("[data-testid=open-in-tab]");
  expect(onOpenTab).toHaveBeenCalledWith("/p/a.ts");
  expect(dlg()).toBeNull();
});

it("GH-504 Open in tab leaves the focus where the caller put it: the dialog does not restore the opener", async () => {
  const opener = document.createElement("button");
  const target = document.createElement("button");
  document.body.append(opener, target);
  const client = fakeClient();
  const store = createEditorStore(() => client);
  await store.open("/p/a.ts", { cwd: "/p", preview: false });
  const Wrapper = () => {
    let open = $state(true); const setOpen = (next: any | ((prev: any) => any)) => (open = typeof next === "function" ? (next as (prev: any) => any)(open) : next);
    return hx(FileDialog, { get open() { return open; }, opener: opener, client: client, status: "connected", cwd: "/p", store: store, get onClose() { return () => setOpen(false); }, onSend: () => {}, onOpenInFiles: () => {}, get onOpenTab() { return () => (setOpen(false), target.focus()); } });
  };
  root.render(Wrapper({})); await settle();
  await flush();
  await click("[data-testid=open-in-tab]");
  await new Promise((r) => setTimeout(r, 100));
  expect(dlg()).toBeNull();
  expect(document.activeElement).toBe(target);
  opener.remove();
  target.remove();
});
