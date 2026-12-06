// @module-tag user-visible
// Ported from packages/web/src/addon-log.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, createRoot, h as hx, settle, type Element as TestElement } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AddonInfo } from "@claude-ui/protocol";
import AddonFrame from "@/markdown/addon-frame.svelte";
import { LOG_KEY, type AddonApi, type AddonLog, type LogOp } from "@web/addons.ts";
import { addonLog } from "@/lib/runes/addons.svelte.ts";
import { flushSync } from "svelte";
import { AddonApiContext } from "@/lib/context.ts";

let root: ReturnType<typeof createRoot> | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => {
  stopLog?.();
  stopLog = undefined;
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
});
async function mount(node: TestElement) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root!.render(node); await settle();
  return el;
}

const stored = () => JSON.parse(localStorage.getItem(LOG_KEY) ?? "{}") as Record<string, { text: string }[]>;
const entry = (text: string) => ({ at: 1, level: "info" as const, text });

let stopLog: (() => void) | undefined;
async function mountLog() {
  let h!: { readonly log: AddonLog; change: (op: LogOp) => void };
  stopLog = $effect.root(() => {
    h = addonLog();
  });
  flushSync();
  await settle();
  return h;
}

const otherTabSaves = (v: object) => {
  localStorage.setItem(LOG_KEY, JSON.stringify(v));
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: LOG_KEY })));
};

it("useAddonLog applies its own lines on top of what another tab saved, in time order", async () => {
  vi.useFakeTimers();
  const h = await mountLog();
  h.change({ add: "a", entry: { ...entry("mine"), at: 2 } }); await settle();
  otherTabSaves({ a: [{ ...entry("theirs"), at: 1 }] });
  expect(h.log.get("a")!.map((e) => e.text)).toEqual(["theirs", "mine"]);
  vi.advanceTimersByTime(300); await settle();
  expect(stored().a!.map((e) => e.text)).toEqual(["theirs", "mine"]);
});

it("useAddonLog: a clear in another tab stays cleared when this tab saves", async () => {
  vi.useFakeTimers();
  localStorage.setItem(LOG_KEY, JSON.stringify({ b: [entry("old b")] }));
  const h = await mountLog();
  h.change({ add: "a", entry: entry("x") }); await settle();
  otherTabSaves({});
  vi.advanceTimersByTime(300); await settle();
  expect(stored().b).toBeUndefined();
  expect(h.log.has("b")).toBe(false);
  expect(stored().a).toHaveLength(1);
});

it("useAddonLog: a clear in this tab is not undone by another tab's save of older lines", async () => {
  vi.useFakeTimers();
  localStorage.setItem(LOG_KEY, JSON.stringify({ a: [entry("old")] }));
  const h = await mountLog();
  h.change({ drop: "a" }); await settle();
  otherTabSaves({ a: [entry("old")] });
  expect(h.log.has("a")).toBe(false);
  vi.advanceTimersByTime(300); await settle();
  expect(stored().a).toBeUndefined();
});

it("useAddonLog saves on pagehide and on unmount, and leaves no timer", async () => {
  vi.useFakeTimers();
  const h = await mountLog();
  h.change({ add: "a", entry: entry("x") }); await settle();
  window.dispatchEvent(new Event("pagehide")); await settle();
  expect(stored().a).toHaveLength(1);
  h.change({ add: "a", entry: entry("y") }); await settle();
  stopLog!(); await settle();
  stopLog = undefined;
  expect(vi.getTimerCount()).toBe(0);
  expect(stored().a).toHaveLength(2);
});

const addon = { name: "example", source: { kind: "local", path: "/x" }, approved: ["log"], state: "enabled", base: "/addon/n/example/", manifest: { name: "example", version: "1", description: "", capabilities: ["log"], themes: [], views: [], commands: [], renderers: [] } } as AddonInfo;

async function frame(sessionId: string) {
  const api: AddonApi = { insert: vi.fn(), status: vi.fn(), toast: vi.fn(), refused: vi.fn(), log: vi.fn() };
  const el = await mount(
    hx(WithContext, { setup: () => AddonApiContext.set(api), child: hx(AddonFrame, { addon: addon, entry: "pane.html", role: sessionId ? "pane" : "render", view: "v", sessionId: sessionId }) }),
  );
  const win = el.querySelector("iframe")!.contentWindow!;
  const send = (data: object) => act(async () => void window.dispatchEvent(new MessageEvent("message", { data: { v: 1, id: "1", type: "log", ...data }, source: win })));
  return { api, send };
}

it("the log bridge call: info by default, levels checked, text capped, allowed in a render frame", async () => {
  const { api, send } = await frame("");
  await send({ text: "hi" });
  await send({ level: "error", text: "bad" });
  await send({ level: "debug", text: "x" });
  await send({ text: "x".repeat(501) });
  await send({ text: 5 });
  expect(api.log).toHaveBeenCalledTimes(2);
  expect(api.log).toHaveBeenNthCalledWith(1, "example", "info", "hi");
  expect(api.log).toHaveBeenNthCalledWith(2, "example", "error", "bad");
  expect(api.refused).toHaveBeenCalledTimes(3);
});

it("the log bridge call is refused without the log capability", async () => {
  const api: AddonApi = { insert: vi.fn(), status: vi.fn(), toast: vi.fn(), refused: vi.fn(), log: vi.fn() };
  const el = await mount(
    hx(WithContext, { setup: () => AddonApiContext.set(api), child: hx(AddonFrame, { addon: { ...addon, approved: [] }, entry: "pane.html", role: "pane", view: "v", sessionId: "s" }) }),
  );
  const win = el.querySelector("iframe")!.contentWindow!;
  window.dispatchEvent(new MessageEvent("message", { data: { v: 1, id: "1", type: "log", text: "hi" }, source: win })); await settle();
  expect(api.log).not.toHaveBeenCalled();
  expect(api.refused).toHaveBeenCalledWith("example", "log", "log needs capability log");
});

it("a pane's status and toast calls reach the app, and prompt.submit is refused even with every capability", async () => {
  const api: AddonApi = { insert: vi.fn(), status: vi.fn(), toast: vi.fn(), refused: vi.fn(), log: vi.fn() };
  const el = await mount(
    hx(WithContext, { setup: () => AddonApiContext.set(api), child: hx(AddonFrame, { addon: { ...addon, approved: ["ui.status", "ui.toast", "prompt.insert", "session.read"] }, entry: "pane.html", role: "pane", view: "v", sessionId: "s1" }) }),
  );
  const win = el.querySelector("iframe")!.contentWindow!;
  const send = (data: object) => act(async () => void window.dispatchEvent(new MessageEvent("message", { data: { v: 1, id: "1", ...data }, source: win })));
  await send({ type: "ui.status", text: "ready" });
  await send({ type: "ui.toast", text: "hello" });
  expect(api.status).toHaveBeenCalledWith("s1", "example", "ready");
  expect(api.toast).toHaveBeenCalledWith("example", "hello");
  expect(api.refused).not.toHaveBeenCalled();
  await send({ type: "prompt.submit", text: "go" });
  expect(api.refused).toHaveBeenCalledTimes(1);
  expect(api.refused).toHaveBeenCalledWith("example", "prompt.submit", expect.any(String));
  expect(api.insert).not.toHaveBeenCalled();
});
