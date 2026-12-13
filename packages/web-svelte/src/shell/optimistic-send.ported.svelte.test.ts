// @module-tag user-visible
// Ported from packages/web/src/optimistic-send.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// Optimistic prompts (GH-133): the bubble, Thinking and skeletons show on Enter, before the daemon replies; the echo replaces them.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";

Element.prototype.scrollIntoView ??= () => {};
window.matchMedia = ((query: string) => ({
  matches: /min-width: (\d+)px/.test(query) ? 1440 >= +/min-width: (\d+)px/.exec(query)![1]! : false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

const NEW = "aaaaaaaa-2222-3333-4444-555555555555";
const OLD = "11111111-2222-3333-4444-555555555555";
const info = { id: NEW, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] };
const item = (id: string, title: string, transcript: boolean): SessionListItem => ({ ...info, id, title, lastActivity: 0, archived: false, transcript }) as SessionListItem;
const defer = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};
const replies: Record<string, unknown> = {};
vi.mock("@xterm/xterm", () => ({ Terminal: class { options = {}; cols = 80; rows = 24; loadAddon() {} open() {} focus() {} write() {} reset() {} onData() {} onResize() {} onSelectionChange() {} onScroll() {} attachCustomKeyEventHandler() {} dispose() {} } }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
let emit: (e: unknown) => void = () => {};
const sent: { type: string; draft?: string; once?: string; marks?: Record<string, number> }[] = [];
const probed: number[] = [];
vi.mock("@web/client.ts", async (orig) => ({
  ...(await orig<typeof import("@web/client.ts")>()),
  connect: (opts: { onEvents: (es: unknown[]) => void; onOpen?: () => void; onStatus?: (s: string) => void }) => {
    emit = (e) => opts.onEvents([e]);
    queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
    return {
      request: async (m: { type: string; draft?: string; once?: string; marks?: Record<string, number> }, o?: { onSent?: () => void }) => (sent.push(m), o?.onSent?.(), typeof replies[m.type] === "function" ? (replies[m.type] as (m: unknown) => unknown)(m) : (replies[m.type] ?? {})),
      probe: () => void probed.push(1),
      onFsChanged: () => () => {},
      onTerminal: () => () => {},
      close() {},
    };
  },
}));
const { default: App } = await import("./app-root.svelte");

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const hiddenTab = "[hidden], [style*='display: none']";
const visible = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)].filter((n) => !n.closest(hiddenTab));
const one = <T extends Element = HTMLElement>(sel: string) => visible<T>(sel)[0];
const box = () => one<HTMLTextAreaElement>('textarea[aria-label="Prompt"], textarea[aria-label="First prompt"]')!;
async function type(text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const enter = () => act(async () => void box().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })));
const mount = async (hash: string) => {
  location.hash = hash;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(App, {}); await settle();
  await act(async () => {});
};

beforeEach(() => {
  sent.length = 0;
  probed.length = 0;
  localStorage.clear();
  for (const k of Object.keys(replies)) delete replies[k];
  Object.assign(replies, {
    "session.list": { sessions: [], projects: ["/p/demo"] },
    "models.list": { models: [] },
    "session.defaultMode": { mode: "default" },
    "fs.list": { entries: [] },
    "fs.search": { paths: [] },
  });
});
afterEach(() => (act(() => root.unmount()), el.remove()));

describe("first prompt", () => {
  

  it("AC1: while the first prompt starts, the side panel shows once (no placeholder footprint) and stays mounted into the session", async () => {
    const create = defer<unknown>();
    replies["session.create"] = () => create.promise;
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    await mount("#new");
    const panel = one('[data-testid="side-panel"]')!;
    expect(panel).toBeTruthy();
    await type("hello");
    await enter();
    expect(visible('[data-testid="starting-session"]')).toHaveLength(1);
    // The panel itself is the only one; the old empty, aria-hidden footprint card is gone.
    expect(document.querySelectorAll('[data-testid="side-panel"]')).toHaveLength(1);
    expect(document.querySelectorAll("main > [aria-hidden]:not(.h-7)")).toHaveLength(0);
    expect(one('[data-testid="side-panel"]')).toBe(panel);
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await create.resolve({ session: info }); await settle();
    await act(async () => {});
    expect(location.hash).toBe(`#${NEW}`);
    expect(document.querySelector('[data-testid="side-panel"]')).toBe(panel);
  });

  

  

  

  

  

  

  
});

describe("later prompts", () => {
  const open = async () => {
    replies["session.list"] = { sessions: [item(OLD, "Demo", true)], projects: ["/p/demo"] };
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info && { ...info, id: OLD }, title: "Demo" };
    await mount(`#${OLD}`);
    await act(async () => {});
  };

  

  

  

  

  it("a dialog command (/mcp) sends nothing and shows no bubble", async () => {
    replies["mcp.list"] = { servers: [] };
    await open();
    await type("/mcp");
    await enter();
    expect(sent.some((m) => m.type === "session.prompt")).toBe(false);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
  });

  

  

  
});
