// @module-tag user-visible
// Ported from packages/web/src/perf-settings.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import type { PerfReport } from "@claude-ui/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PerformanceSection from "./perf-settings.svelte";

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

let root: ReturnType<typeof createRoot>;
let host: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const mount = async (request: (m: { type: string }) => Promise<unknown>) => {
  root.render(PerformanceSection, { request: request as never }); await settle();
  await ((await vi.advanceTimersByTimeAsync(0))); await settle();
};
const text = () => host.textContent ?? "";

it("Export JSON has no titles, prompts or paths", async () => {
  const r = report();
  const blobs: Blob[] = [];
  URL.createObjectURL = ((b: Blob) => (blobs.push(b), "blob:x")) as never;
  URL.revokeObjectURL = (() => {}) as never;
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await mount(async () => r);
  (host.querySelector('[data-testid="perf-export"]') as HTMLElement).click(); await settle();
  expect(click).toHaveBeenCalled();
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  expect(revoke).not.toHaveBeenCalled();
  await ((await vi.advanceTimersByTimeAsync(10_000))); await settle();
  expect(revoke).toHaveBeenCalledWith("blob:x");
  const json = await blobs[0]!.text();
  const out = JSON.parse(json) as { app: { web: string }; report: PerfReport };
  expect(out.report).toEqual(r);
  expect(json).not.toMatch(/\/home\/|[A-Za-z]:\\|secret/);
});

