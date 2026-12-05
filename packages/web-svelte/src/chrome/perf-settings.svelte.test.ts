// @module-tag user-visible
import { flushSync } from "svelte";
import type { PerfReport } from "@claude-ui/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Perf from "./perf-settings.svelte";
import { q, render } from "./settings-test-utils.svelte";

const report = (): PerfReport => ({
  daemon: {
    pid: 1,
    version: "1.2.3",
    since: Date.UTC(2026, 9, 1),
    monitor: true,
    eld: { excessP95: 1.5, excessMax: 42, idleP50: 62.5, resolutionMs: 50 },
    elu: 0.034,
    handlers: { "session.subscribe": { n: 3, p50: 120, max: 480 }, "git.log": { n: 40, p50: 8, p95: 30, max: 55 } },
    spans: { "session.open": { n: 2, p50: 300, max: 900 } },
    children: { "git log": { n: 40, p50: 6, p95: 20, max: 33 }, claude: { n: 1, p50: 25, max: 25 } },
    memory: [
      { at: 1, rss: 100e6, heapUsed: 40e6 },
      { at: 2, rss: 120e6, heapUsed: 50e6 },
    ],
    worst: [
      { kind: "stall", at: 5, ms: 650, spans: [{ name: "session.open", id: 3 }] },
      { kind: "child", at: 6, cmd: "git", sub: "log", ms: 250, thread: "worker", request: "git.log", exit: 0 },
    ],
    cost: { ownMs: 1.5, wallMs: 60_000 },
  },
});

let view: ReturnType<typeof render> | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  view?.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  flushSync();
};
const mountPerf = async (request: (m: { type: string }) => Promise<unknown>) => {
  view = render(Perf, { request });
  await advance(0);
};
const text = () => document.body.textContent ?? "";

it("shows excess delay, ELU, slowest requests and spans, processes, stalls, memory and cost; p95 is — when n < 30; real tables named by their title", async () => {
  await mountPerf(async () => report());
  expect(text()).toContain("1.5 ms");
  expect(text()).toContain("3.4 %");
  expect(q("perf-slowest")?.textContent).toContain("session.subscribe");
  expect(q("perf-slowest")?.textContent).toContain("session.open");
  expect(q("perf-processes")?.textContent).toContain("git log");
  const events = q("perf-events")?.textContent ?? "";
  expect(events).toContain("session.open");
  expect(events).toContain("git.log");
  expect(document.querySelector('[data-testid="perf-memory"] svg')).toBeTruthy();
  expect(text()).toContain("120 MB");
  expect(text()).toMatch(/Monitor cost.*1\.5 ms/);
  const row = (name: string) => [...document.querySelectorAll('[data-testid="perf-slowest"] [data-row]')].find((r) => r.textContent?.includes(name))!;
  expect(row("session.subscribe").textContent).toContain("—");
  expect(row("git.log").textContent).toContain("30 ms");
  const t = document.querySelector('[data-testid="perf-slowest"] table')!;
  expect(t.getAttribute("aria-labelledby")).toBe("perf-slowest-title");
  expect([...t.querySelectorAll("thead th[scope=col]")].map((h) => h.textContent)).toEqual(["Name", "n", "p50", "p95", "Worst"]);
  expect(t.querySelector("tbody th[scope=row]")?.textContent).toBeTruthy();
});

it("says so when the monitor is off", async () => {
  const r = report();
  r.daemon.monitor = false;
  await mountPerf(async () => r);
  expect(text()).toContain("The monitor is off");
});

it("Clear sends perf.clear and reloads", async () => {
  const sent: string[] = [];
  await mountPerf(async (m) => (sent.push(m.type), m.type === "perf.clear" ? {} : report()));
  sent.length = 0;
  q("perf-clear")!.click();
  await advance(0);
  expect(sent).toEqual(["perf.clear", "perf.report"]);
});

it("Export JSON has the report and no paths", async () => {
  const r = report();
  const blobs: Blob[] = [];
  URL.createObjectURL = ((b: Blob) => (blobs.push(b), "blob:x")) as never;
  URL.revokeObjectURL = (() => {}) as never;
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await mountPerf(async () => r);
  q("perf-export")!.click();
  expect(click).toHaveBeenCalled();
  const json = await blobs[0]!.text();
  const out = JSON.parse(json) as { app: { web: string }; report: PerfReport };
  expect(out.report).toEqual(r);
  expect(json).not.toMatch(/\/home\/|[A-Za-z]:\\|secret/);
});

it("polls every 5 s while mounted and stops on unmount", async () => {
  const request = vi.fn(async () => report());
  await mountPerf(request as never);
  expect(request).toHaveBeenCalledTimes(1);
  await advance(5000);
  expect(request).toHaveBeenCalledTimes(2);
  view!.unmount();
  await advance(20_000);
  expect(request).toHaveBeenCalledTimes(2);
});

it("shows First send rows in mark order and Wait before handler rows; hides both for an older daemon", async () => {
  const r = report();
  const h = (p50: number) => ({ n: 4, p50, max: p50 * 2 });
  r.daemon.client = { "firstSend.tab": h(400), "firstSend.sent": h(10), "firstSend.taken": h(300) };
  r.daemon.queue = { "session.create": h(0.4), "fs.list": h(0.1) };
  await mountPerf(async () => r);
  const rows = [...document.querySelectorAll('[data-testid="perf-first-send"] [data-row] th')].map((x) => x.textContent);
  expect(rows).toEqual(["Request sent", "First message taken", "Session tab shown"]);
  expect(q("perf-queue")?.textContent).toContain("session.create");
  view!.unmount();
  await mountPerf(async () => report());
  expect(q("perf-first-send")).toBeNull();
  expect(q("perf-queue")).toBeNull();
});
