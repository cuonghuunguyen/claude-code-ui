// A fake daemon client and a render helper for the tests of the whole shell (port of packages/web/src/app.test.tsx 1-133).
// A test file mocks the client with `vi.mock("@web/client.ts", async (orig) => ({ ...(await orig()), connect: (await import("./app-test-utils.svelte.ts")).fakeConnect }))`.
import { flushSync, mount, unmount } from "svelte";
import AppRoot from "./app-root.svelte";

Element.prototype.scrollIntoView ??= () => {};

/** The width the `min-width` media queries answer for; change it before `renderApp()`. */
export const screen = { width: 1440 };
window.matchMedia = ((query: string) => ({
  // Live like a real MediaQueryList.
  get matches() {
    return /min-width: (\d+)px/.test(query) ? screen.width >= +/min-width: (\d+)px/.exec(query)![1]! : false;
  },
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

/** Reply of each request type: a value, or a function of the message (may return a promise). Reset by the test. */
export const replies: Record<string, unknown> = {};
/** Every request the page sent. */
export const sent: { type: string; [k: string]: unknown }[] = [];
export let emit: (e: unknown) => void = () => {};
export let emitBatch: (es: unknown[]) => void = () => {};
export let sessionsChanged: (m: unknown) => void = () => {};
export let reconnect: (hello?: unknown) => void = () => {};
export let setStatus: (s: string) => void = () => {};
export let settingsChanged: (m: unknown) => void = () => {};
export let slept: (m: unknown) => void = () => {};
export let planUsage: (u: unknown) => void = () => {};
export let accountUsage: (key: string, u: unknown) => void = () => {};
export const probed: number[] = [];

type Opts = {
  onEvents: (es: unknown[]) => void;
  onOpen?: (hello?: unknown) => void;
  onStatus?: (s: string) => void;
  onSessionsChanged?: (m: unknown) => void;
  onSettingsChanged?: (m: unknown) => void;
  onSlept?: (m: unknown) => void;
  onPlanUsage?: (u: unknown) => void;
  onAccountUsage?: (k: string, u: unknown) => void;
};
/** `connect` of a fake daemon: connects in a microtask and answers from `replies`. */
export function fakeConnect(opts: Opts) {
  emit = (e) => opts.onEvents([e]);
  emitBatch = opts.onEvents;
  slept = opts.onSlept ?? (() => {});
  planUsage = opts.onPlanUsage ?? (() => {});
  accountUsage = opts.onAccountUsage ?? (() => {});
  settingsChanged = opts.onSettingsChanged ?? (() => {});
  sessionsChanged = opts.onSessionsChanged ?? (() => {});
  reconnect = opts.onOpen ?? (() => {});
  setStatus = opts.onStatus ?? (() => {});
  queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
  return {
    request: async (m: { type: string }, o?: { onSent?: () => void }) => (sent.push(m), o?.onSent?.(), typeof replies[m.type] === "function" ? (replies[m.type] as (m: unknown) => unknown)(m) : (replies[m.type] ?? {})),
    stream: async () => ({}),
    probe: () => void probed.push(1),
    search: async () => ({}),
    onFsChanged: () => () => {},
    onTerminal: () => () => {},
    close() {},
  };
}

export function resetFakeDaemon() {
  sent.length = 0;
  probed.length = 0;
  for (const k of Object.keys(replies)) delete replies[k];
  screen.width = 1440;
}

/** Mounts the app into the document; `unmount()` tears it down. */
export function renderApp() {
  const el = document.body.appendChild(document.createElement("div"));
  const app = mount(AppRoot, { target: el });
  flushSync();
  return {
    el,
    unmount() {
      void unmount(app);
      el.remove();
    },
  };
}

/** Lets timers, microtasks and the effects they trigger run. */
export const settle = async (ms = 40) => {
  flushSync();
  await new Promise((r) => setTimeout(r, ms));
  flushSync();
};
export const tabIds = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>('[data-testid="tab-strip"] [data-testid="tab"]')].map((t) => t.dataset.tabId);
export const toast = (el: ParentNode) => el.querySelector<HTMLElement>('[data-testid="toast"]');
export const press = async (init: KeyboardEventInit, target: EventTarget = document.body) => {
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  await settle(0);
};
