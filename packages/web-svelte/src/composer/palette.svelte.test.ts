// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaletteItem } from "@web/palette-types.ts";
import CommandPalette from "./palette.svelte";
import type { Messages } from "./palette.types.ts";

Element.prototype.scrollIntoView ??= () => {};

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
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
    groupId: "Commands",
    group: "Commands",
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

const settle = async (ms = 0) => {
  await new Promise((r) => setTimeout(r, ms));
  flushSync();
  await Promise.resolve();
  flushSync();
};

type Files = { search: (query: string) => Promise<string[]>; open: (path: string) => void };
async function render(start?: string, items = ITEMS, files?: Files, messages?: Messages, more?: () => Promise<PaletteItem[]>) {
  const onClose = vi.fn();
  const props = $state({ items, start, files, messages, more, onClose });
  app = mount(CommandPalette, { target: document.body, props });
  await settle();
  const el = document.body;
  const input = () => el.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
  const rows = () => [...el.querySelectorAll<HTMLElement>('[role="option"]')];
  const type = async (value: string) => {
    input().value = value;
    input().dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  };
  const key = async (k: string) => {
    const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
    input().dispatchEvent(e);
    await settle();
    return e;
  };
  return { el, input, rows, type, key, onClose, props };
}

const groups = (el: ParentNode) => [...el.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"));

describe("CommandPalette", () => {
  it("lists commands with their shortcut chips and the sessions, grouped; the search box has focus", async () => {
    const { el, input, rows } = await render();
    expect(document.activeElement).toBe(input());
    expect(groups(el)).toEqual(["Commands", "Sessions"]);
    expect(rows().map((r) => r.dataset.id)).toEqual(["new", "model", "s1"]);
    expect([...rows()[0]!.querySelectorAll('[data-testid="keybind"] span')].map((s) => s.textContent)).toEqual(["Ctrl", "Shift", "S"]);
  });

  it("typing filters by title or description; Enter runs the active item and closes", async () => {
    const { type, rows, key, onClose } = await render();
    await type("api");
    expect(rows().map((r) => r.dataset.id)).toEqual(["s1"]);
    await key("Enter");
    expect(onClose).toHaveBeenCalled();
    expect(openTab).toHaveBeenCalled();
  });

  it("an item with a page opens it; Backspace on an empty query goes back", async () => {
    const { rows, key, input } = await render();
    await key("ArrowDown");
    await key("Enter");
    expect(input().placeholder).toBe("Choose model");
    expect(rows().map((r) => r.dataset.id)).toEqual(["opus", "sonnet"]);
    expect(rows()[0]!.querySelector('[aria-label="current"]')).not.toBeNull();
    await key("Backspace");
    expect(rows().map((r) => r.dataset.id)).toEqual(["new", "model", "s1"]);
  });

  it("start opens a page directly; choosing runs it", async () => {
    const { rows, key } = await render("model");
    expect(rows().map((r) => r.dataset.id)).toEqual(["opus", "sonnet"]);
    await key("ArrowUp");
    await key("Enter");
    expect(setModel).toHaveBeenCalledWith("sonnet");
  });

  it("Esc closes and does not reach other listeners (Esc stops a turn)", async () => {
    const { key, onClose } = await render();
    const other = vi.fn();
    window.addEventListener("keydown", other);
    const e = await key("Escape");
    window.removeEventListener("keydown", other);
    expect(onClose).toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
    expect(other).not.toHaveBeenCalled();
  });

  it("no match shows No results", async () => {
    const { type, el } = await render();
    await type("zzz");
    expect(el.querySelector('[role="status"]')?.textContent?.trim()).toBe("No results");
  });

  it("an option page starts on the current value, so Enter keeps it", async () => {
    const items: PaletteItem[] = [
      { id: "m", groupId: "Commands", group: "Commands", title: "Change model", page: { placeholder: "Choose model", items: [{ id: "a", groupId: "Models", group: "Models", title: "A", run: noop }, { id: "b", groupId: "Models", group: "Models", title: "B", checked: true, run: () => setModel("b") }] } },
    ];
    const { rows } = await render("m", items);
    expect(rows().map((r) => r.getAttribute("aria-selected"))).toEqual(["false", "true"]);
  });

  it("empty query lists commands and recent sessions only; a query also finds the older ones, at most 50 per group", async () => {
    const sessions: PaletteItem[] = Array.from({ length: 80 }, (_, i) => ({ id: `s${i}`, groupId: "app.palette.groupSessions", group: "Sessions", title: `Task ${i}`, searchOnly: i >= 5, run: noop }));
    const { rows, type } = await render(undefined, [ITEMS[0]!, ...sessions]);
    expect(rows().map((r) => r.dataset.id)).toEqual(["new", "s0", "s1", "s2", "s3", "s4"]);
    await type("task 7");
    expect(rows().map((r) => r.dataset.id)).toEqual(["s7", ...Array.from({ length: 10 }, (_, i) => `s${70 + i}`)]);
    await type("task");
    expect(rows()).toHaveLength(50);
  });

  it("a session row shows the open-tab marker and the relative time; a long title truncates with a tooltip", async () => {
    const title = "A very long session title that does not fit into one palette row at all";
    const { rows } = await render(undefined, [{ id: "s", groupId: "app.palette.groupSessions", group: "Sessions", title, description: "api", cwd: "/w/api", open: true, meta: "2m", run: noop }]);
    const row = rows()[0]!;
    expect(row.title).toBe(title);
    expect(row.querySelector('[data-testid="open-marker"]')).not.toBeNull();
    expect(row.querySelector('[data-testid="palette-meta"]')?.textContent).toBe("2m");
  });

  it("a query also searches files of the shown session (Files group, folders left out); Enter opens the file", async () => {
    const open = vi.fn();
    const search = vi.fn(async (q: string) => (q ? ["src/", "src/login.ts"] : []));
    const { rows, type, key, el, input } = await render(undefined, ITEMS, { search, open });
    expect(input().placeholder).toBe("Search files, commands, and sessions");
    expect(search).not.toHaveBeenCalled();
    await type("ts");
    expect(groups(el)).toEqual(["Files"]);
    expect(rows()[0]!.textContent?.replace(/\s+/g, "")).toBe("src/login.ts");
    await key("Enter");
    expect(open).toHaveBeenCalledWith("src/login.ts");
  });

  it("keeps the list it opened with: Stop stays when the turn ends while the palette is open", async () => {
    const stop = vi.fn();
    const items: PaletteItem[] = [ITEMS[0]!, { id: "stop", groupId: "Commands", group: "Commands", title: "Stop", keys: "escape", run: stop }];
    const { rows, type, key, props } = await render(undefined, items);
    await type("Stop");
    props.items = [ITEMS[0]!];
    await settle();
    expect(rows().map((r) => r.textContent?.replace(/\s+/g, ""))).toEqual(["StopEsc"]);
    await key("Enter");
    expect(stop).toHaveBeenCalled();
  });

  it("fetches the extra rows once the first query is typed and lists them before the sessions", async () => {
    const open = vi.fn();
    const more = vi.fn(async (): Promise<PaletteItem[]> => [{ id: "mcp:ctx", groupId: "MCP servers", group: "MCP servers", title: "ctx", description: "Open MCP server details", meta: "⚠ Needs Auth", searchOnly: true, run: open }]);
    const { el, rows, type } = await render(undefined, ITEMS, undefined, undefined, more);
    expect(more).not.toHaveBeenCalled();
    await type("c");
    await type("i");
    expect(more).toHaveBeenCalledTimes(1);
    const row = rows().find((r) => r.textContent?.includes("ctx"))!;
    expect(row.querySelector('[data-testid="palette-title"]')!.textContent).toBe("ctx");
    expect(row.querySelector('[data-testid="palette-meta"]')!.textContent).toBe("⚠ Needs Auth");
    expect(groups(el)).toEqual(["Commands", "MCP servers", "Sessions"]);
    row.click();
    flushSync();
    expect(open).toHaveBeenCalled();
  });
});

const HIT = { sessionId: "sx", cwd: "/proj", title: "Old chat", hits: [{ messageId: "m1", role: "assistant" as const, snippet: "…the Zebra crossing…" }] };
const DONE = { scannedFiles: 1, scannedBytes: 10, ms: 5 };
const msgSearch = () => {
  const calls: { q: string; cwd?: string; onResult: (r: typeof HIT) => void; done: (r: typeof DONE) => void }[] = [];
  const open = vi.fn();
  const search = vi.fn((q: string, cwd: string | undefined, onResult: (r: typeof HIT) => void) => new Promise<typeof DONE>((done) => calls.push({ q, cwd, onResult, done })));
  return { calls, open, search, messages: { cwd: "/proj", search, open } as unknown as Messages };
};

describe("CommandPalette message search", () => {
  it("a query of 2+ chars searches the project's messages after 250 ms; hits list under Messages with the match highlighted", async () => {
    const m = msgSearch();
    const { el, rows, type } = await render(undefined, ITEMS, undefined, m.messages);
    await type("zebra");
    expect(m.search).not.toHaveBeenCalled();
    await settle(300);
    expect(m.search).toHaveBeenCalledTimes(1);
    expect(m.calls[0]).toMatchObject({ q: "zebra", cwd: "/proj" });
    m.calls[0]!.onResult(HIT);
    m.calls[0]!.done(DONE);
    await settle();
    const row = rows().find((r) => r.dataset.id === "msg:sx:m1")!;
    expect(row.querySelector('[data-testid="palette-title"]')!.textContent).toBe("Old chat");
    expect(row.querySelector("mark")!.textContent).toBe("Zebra");
    expect(el.querySelector('[role="group"][aria-label="Messages"]')).not.toBeNull();
  });

  it("Enter on a message hit closes the palette and opens the session at that hit", async () => {
    const m = msgSearch();
    const { type, key, onClose } = await render(undefined, ITEMS, undefined, m.messages);
    await type("zebra");
    await settle(300);
    m.calls[0]!.onResult(HIT);
    m.calls[0]!.done(DONE);
    await settle();
    await key("Enter");
    expect(m.open).toHaveBeenCalledWith("sx", HIT.hits[0], "zebra");
    expect(onClose).toHaveBeenCalled();
  });

  it("a newer query drops late results of the older one", async () => {
    const m = msgSearch();
    const { rows, type } = await render(undefined, ITEMS, undefined, m.messages);
    await type("zebra");
    await settle(300);
    await type("zebras");
    await settle(300);
    expect(m.calls.map((c) => c.q)).toEqual(["zebra", "zebras"]);
    m.calls[0]!.onResult(HIT);
    await settle();
    expect(rows().some((r) => r.dataset.id?.startsWith("msg:sx"))).toBe(false);
  });

  it('"Search messages in all projects" reruns without cwd and keeps the palette open', async () => {
    const m = msgSearch();
    const { rows, type, key, onClose } = await render(undefined, ITEMS, undefined, m.messages);
    await type("zebra");
    await settle(300);
    m.calls[0]!.done(DONE);
    await settle();
    const all = rows().findIndex((r) => r.dataset.id === "msg:all");
    for (let i = 0; i < all; i++) await key("ArrowDown");
    await key("Enter");
    expect(onClose).not.toHaveBeenCalled();
    await settle(300);
    expect(m.calls[1]).toMatchObject({ q: "zebra", cwd: undefined });
  });

  it("closing the palette cancels the running search", async () => {
    const m = msgSearch();
    const { type } = await render(undefined, ITEMS, undefined, m.messages);
    await type("zebra");
    await settle(300);
    unmount(app!);
    app = undefined;
    expect(m.search).toHaveBeenLastCalledWith("", undefined, expect.any(Function));
  });

  it("a one-char query and option pages do not search", async () => {
    const m = msgSearch();
    const { type, key } = await render(undefined, ITEMS, undefined, m.messages);
    await type("z");
    await settle(300);
    await type("");
    await type("model");
    await key("Enter");
    await type("op");
    await settle(300);
    expect(m.search).not.toHaveBeenCalled();
  });

  it("the search starts 250 ms after the last keystroke", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const m = msgSearch();
      const { input } = await (async () => {
        const onClose = vi.fn();
        app = mount(CommandPalette, { target: document.body, props: { items: ITEMS, messages: m.messages, onClose } });
        flushSync();
        return { input: () => document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')! };
      })();
      const type = (v: string) => {
        input().value = v;
        input().dispatchEvent(new Event("input", { bubbles: true }));
        flushSync();
      };
      type("zeb");
      vi.advanceTimersByTime(200);
      type("zebra");
      vi.advanceTimersByTime(249);
      expect(m.search).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(m.search).toHaveBeenCalledTimes(1);
      expect(m.calls[0]!.q).toBe("zebra");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keys pressed while an input method composes in the search box (Enter, Esc) go to the IME", async () => {
    const { type, key, onClose, input } = await render();
    await type("tiê");
    const enter = new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, isComposing: true, bubbles: true, cancelable: true });
    input().dispatchEvent(enter);
    const esc = new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true });
    input().dispatchEvent(esc);
    await settle();
    expect(enter.defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    await key("Escape");
    expect(onClose).toHaveBeenCalled();
  });

  it("a message hit whose snippet holds pasted_content tags shows them without the tags", async () => {
    const m = msgSearch();
    const { rows, type } = await render(undefined, ITEMS, undefined, m.messages);
    await type("zebra");
    await settle(300);
    const hit = { ...HIT, hits: [{ messageId: "m1", role: "assistant" as const, snippet: '…_content id="9f3a"> aaa bbb the Zebra crossing ccc </pasted_content id="9f3a"> and </pasted_con' }] };
    m.calls[0]!.onResult(hit);
    m.calls[0]!.done(DONE);
    await settle();
    const row = rows().find((r) => r.dataset.id === "msg:sx:m1")!;
    expect(row.querySelector('[data-testid="palette-snippet"]')!.textContent).toBe("…aaa bbb the Zebra crossing ccc and");
  });
});
