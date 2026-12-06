// @module-tag user-visible
// Ported from packages/web/src/palette.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, collapse, createRoot, settle as settleDom } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import CommandPalette from "./palette.svelte";
import { matchItems } from "@web/palette-logic.ts";
import { type PaletteItem } from "@web/palette-types.ts";

Element.prototype.scrollIntoView ??= () => {};

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const newSession = vi.fn();
const setModel = vi.fn();
const openTab = vi.fn();
const noop = () => {};
const ITEMS: PaletteItem[] = [
  { id: "new", groupId: "Commands", group: "Commands", title: "New session", keys: "mod+shift+s", run: newSession },
  {
    id: "model",
    groupId: "Commands", group: "Commands",
    title: "Change model",
    keys: "mod+'",
    page: {
      placeholder: "Choose model",
      items: [
        { id: "opus", groupId: "Models", group: "Models", title: "Opus", checked: true, run: () => setModel("opus") },
        { id: "sonnet", groupId: "Models", group: "Models", title: "Sonnet", run: () => setModel("sonnet") },
      ],
    },
  },
  { id: "s1", groupId: "app.palette.groupSessions", group: "Sessions", title: "Fix login", description: "api", run: openTab },
];

async function render(start?: string, items = ITEMS, files?: ComponentProps<typeof CommandPalette>["files"], messages?: ComponentProps<typeof CommandPalette>["messages"]) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const onClose = vi.fn();
  root!.render(CommandPalette, { items: items, start: start, files: files, messages: messages, onClose: onClose }); await settleDom();
  const input = () => el.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
  const rows = () => [...el.querySelectorAll<HTMLElement>('[role="option"]')];
  const type = async (value: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(input(), value);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const key = async (k: string) => {
    const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
    input().dispatchEvent(e); await settleDom();
    return e;
  };
  return { el, input, rows, type, key, onClose };
}

it("a session row shows the project avatar, the open-tab marker and the relative time; a long title truncates with a tooltip", async () => {
  const title = "A very long session title that does not fit into one palette row at all";
  const { rows } = await render(undefined, [{ id: "s", groupId: "app.palette.groupSessions", group: "Sessions", title, description: "api", cwd: "/w/api", open: true, meta: "2m", run: noop }]);
  const row = rows()[0]!;
  expect(row.title).toBe(title);
  expect(row.querySelector('[data-testid="open-marker"]')).not.toBeNull();
  expect(collapse(row.querySelector("[aria-hidden]")?.textContent)).toBe("A");
  expect(collapse(row.querySelector('[data-testid="palette-meta"]')?.textContent)).toBe("2m");
});

it("closes cleanly where scrollIntoView returns a Promise (current Chromium): no effect returns it as its cleanup", async () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => Promise.resolve() as never);
  const { key } = await render();
  await key("ArrowDown");
  const errors: unknown[] = [];
  const onError = (e: ErrorEvent) => (errors.push(e.error), e.preventDefault());
  window.addEventListener("error", onError);
  root!.unmount(); await settleDom();
  window.removeEventListener("error", onError);
  root = undefined;
  expect(errors).toEqual([]);
  scroll.mockRestore();
});

const HIT = { sessionId: "sx", cwd: "/proj", title: "Old chat", hits: [{ messageId: "m1", role: "assistant" as const, snippet: "…the Zebra crossing…" }] };
const DONE = { scannedFiles: 1, scannedBytes: 10, ms: 5 };
const settle = (ms = 300) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const msgSearch = () => {
  const calls: { q: string; cwd?: string; onResult: (r: typeof HIT) => void; done: (r: typeof DONE) => void }[] = [];
  const open = vi.fn();
  const search = vi.fn((q: string, cwd: string | undefined, onResult: (r: typeof HIT) => void) => new Promise<typeof DONE>((done) => calls.push({ q, cwd, onResult, done })));
  return { calls, open, search, messages: { cwd: "/proj", search, open } };
};

it("the commands group is never cut: every command stays listed, other groups stop at 50", () => {
  const commands: PaletteItem[] = Array.from({ length: 80 }, (_, i) => ({ id: `c${i}`, groupId: "app.palette.groupCommands", group: "Commands", title: `Command ${i}`, run: noop }));
  const sessions: PaletteItem[] = Array.from({ length: 80 }, (_, i) => ({ id: `s${i}`, groupId: "app.palette.groupSessions", group: "Sessions", title: `Task ${i}`, run: noop }));
  const all = [...commands, ...sessions];
  expect(matchItems(all, "").filter((i) => i.id.startsWith("c"))).toHaveLength(80);
  expect(matchItems(all, "").filter((i) => i.id.startsWith("s"))).toHaveLength(50);
  expect(matchItems(all, "command 7").map((i) => i.id)).toEqual(["c7", ...Array.from({ length: 10 }, (_, i) => `c${70 + i}`)]);
});
