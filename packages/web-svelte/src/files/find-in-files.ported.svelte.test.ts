// @module-tag user-visible
// Ported from packages/web/src/find-in-files.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle, squash } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FsGrepResult, FsReplaceResult } from "@claude-ui/protocol";
import FindInFiles from "./find-in-files.svelte";
import { type FindQuery, type FindReplace } from "./find-in-files.types.ts";
import { FIND_HISTORY_KEY } from "@web/find-in-files.ts";

let root: ReturnType<typeof createRoot> | undefined;
beforeEach(() => (localStorage.clear(), vi.useFakeTimers()));
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const RESULT: FsGrepResult = {
  files: [
    { path: "src/a.ts", lines: [{ n: 1, text: "before" }, { n: 2, text: "a needle here", ranges: [[2, 8]] }, { n: 9, text: "needle again", ranges: [[0, 6]] }] },
    { path: "b.md", lines: [{ n: 4, text: "needle", ranges: [[0, 6]] }] },
  ],
  matches: 3, ms: 2, includeIgnored: false, git: true,
};

const DRY: FsReplaceResult = {
  files: [
    { path: "src/a.ts", mtime: 11, size: 22, lines: [{ n: 2, after: "a pin here", ranges: [[2, 5]] }, { n: 9, none: true }] },
    { path: "b.md", mtime: 33, size: 44, lines: [{ n: 4, after: "pin", ranges: [[0, 3]] }] },
  ],
  changedFiles: 0, changedLines: 0,
};

async function render(over: { res?: FsGrepResult | Error; connected?: boolean; initialQuery?: string; initialReplace?: boolean; unsaved?: string[]; dry?: FsReplaceResult | Error; apply?: FsReplaceResult } = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const onSearch = vi.fn(async (_q: FindQuery) => {
    if (over.res instanceof Error) throw over.res;
    return over.res ?? RESULT;
  });
  const onReplace = vi.fn(async (r: FindReplace): Promise<FsReplaceResult> => {
    if (r.dryRun) {
      if (over.dry instanceof Error) throw over.dry;
      return over.dry ?? DRY;
    }
    return over.apply ?? { files: [], changedFiles: 2, changedLines: 3, undoId: "u1" };
  });
  const onUndo = vi.fn(async (_id: string, _u: string[]): Promise<FsReplaceResult> => ({ files: [], changedFiles: 2, changedLines: 3 }));
  const handlers = { onOpen: vi.fn(), onClose: vi.fn(), onReplace, onUndo, isUnsaved: (p: string) => !!over.unsaved?.includes(p) };
  root!.render(FindInFiles, { connected: over.connected ?? true, initialQuery: over.initialQuery, initialReplace: over.initialReplace, onSearch: onSearch, ...handlers }); await settle();
  const q = (id: string) => el.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
  const set = (input: HTMLInputElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const type = (value: string) => set(q("find-query"), value);
  const wait = (ms = 300) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const key = async (k: string, target: Element = q("find-query"), init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e); await settle();
    return e;
  };
  const matches = () => [...el.querySelectorAll<HTMLElement>('[data-testid="find-match"]')];
  return { el, q, type, set, wait, key, matches, onSearch, ...handlers };
}

it("renders no stray 0 under a file header and says 1 match in 1 file", async () => {
  const one: FsGrepResult = { files: [{ path: "a.ts", lines: [{ n: 1, text: "needle", ranges: [[0, 6]] }] }], matches: 1, ms: 1, includeIgnored: false, git: true };
  const { el, type, wait } = await render({ res: one });
  await type("needle");
  await wait();
  expect(squash(el.querySelector('[data-testid="find-results"]')!.textContent)).toBe("a.ts1needle");
  expect(el.querySelector('[data-testid="find-status"]')!.textContent).toBe("1 match in 1 file");
});

it("regex_unsupported shows plain words", async () => {
  const a = await render({ res: Object.assign(new Error("x"), { code: "regex_unsupported" }) });
  await a.type("a");
  await a.wait();
  expect(a.el.querySelector('[role="alert"]')!.textContent).toContain("no Perl regex support");
});

async function replaceMode(over: Parameters<typeof render>[0] = {}) {
  const r = await render({ initialReplace: true, ...over });
  await r.type("needle");
  await r.wait();
  await r.set(r.q("find-replace"), "pin");
  await r.wait();
  return r;
}
const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true })));

