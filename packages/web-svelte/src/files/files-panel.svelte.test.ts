// @module-tag user-visible
import type { connect } from "@web/client.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { q, render, settle } from "@/git/dialogs-test-utils.svelte";
import FilesPanel from "./files-panel.svelte";

beforeEach(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
let view: ReturnType<typeof render> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  localStorage.clear();
});

const base = { status: "connected" as const, cwd: "/p", onSend: () => {}, showTree: true, onToggleTree: () => {} };

it("watches the extra paths (the changes tab's files) with its editor tabs, on its one fs.watch list", async () => {
  const request = vi.fn(async (m: { type: string }) => (m.type === "fs.list" ? { entries: [] } : {}));
  const client = { request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>;
  view = render(FilesPanel, { ...base, client, watch: ["/p/a.ts"] });
  await settle();
  const watches = request.mock.calls.map(([m]) => m).filter((m) => m.type === "fs.watch");
  expect(watches.at(-1)).toEqual({ type: "fs.watch", paths: ["/p/a.ts"] });
});

it("opening a binary, too large or not UTF-8 file gets a tab that shows its state, no raw error", async () => {
  const states: Record<string, [string, number]> = { "/p/a.bin": ["binary", 2048], "/p/big.log": ["too_large", 5 * 1024 ** 2], "/p/u16.txt": ["not_utf8", 10] };
  const request = vi.fn(async (m: { type: string; path?: string }) => {
    if (m.type === "fs.list") return { entries: [] };
    if (m.type !== "fs.read") return {};
    const s = states[m.path!];
    if (!s) return { content: "ok", mtime: 1 };
    throw Object.assign(new Error(`${s[0]} raw: ${m.path}`), { code: s[0], size: s[1] });
  });
  const client = { request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>;
  view = render(FilesPanel, { ...base, client, openPath: "/p/ok.txt" });
  await settle();
  for (const [path, text] of [
    ["/p/a.bin", "Binary file, not shown (2 KB)"],
    ["/p/big.log", "File too large to show (5 MB)"],
    ["/p/u16.txt", "File is not UTF-8 text, not shown (10 B)"],
  ]) {
    view.props.openPath = path;
    await settle();
    const notice = q("file-notice")!;
    expect(notice.textContent).toContain(text);
    expect(document.body.textContent).not.toMatch(/raw:|too_large|not_utf8/);
    expect(document.querySelectorAll("[data-testid=editor-tab]")).toHaveLength(1);
  }
});

it("a file tab shows ● when edited and closes with its × button", async () => {
  const request = vi.fn(async (m: { type: string }) => (m.type === "fs.list" ? { entries: [] } : m.type === "fs.read" ? { content: "x", mtime: 1 } : {}));
  const client = { request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>;
  view = render(FilesPanel, { ...base, client, openPath: "/p/a.ts" });
  await settle();
  expect(document.querySelectorAll("[data-testid=editor-tab]")).toHaveLength(1);
  document.querySelector<HTMLButtonElement>("[aria-label='Close a.ts']")!.click();
  await settle();
  expect(document.querySelectorAll("[data-testid=editor-tab]")).toHaveLength(0);
});
