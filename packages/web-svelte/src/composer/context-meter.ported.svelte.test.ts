// @module-tag user-visible
// Ported from packages/web/src/context-meter.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle, squash } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it } from "vitest";
import type { ContextUsage } from "@claude-ui/protocol";
import ContextMeter from "./context-meter.svelte";
import { applyEvent, emptySession, timeline } from "@web/store.ts";

const usage: ContextUsage = {
  totalTokens: 25815,
  maxTokens: 1000000,
  percentage: 3,
  categories: [
    { name: "System tools", tokens: 5161, kind: "used" },
    { name: "Messages", tokens: 20654, kind: "used" },
    { name: "Autocompact buffer", tokens: 33000, kind: "buffer" },
    { name: "Free space", tokens: 941185, kind: "free" },
  ],
};

let unmount = () => {};
afterEach(() => unmount());

async function render(u: ContextUsage) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(ContextMeter, { usage: u }); await settle();
  unmount = () => (root.unmount(), el.remove());
  return { el, rerender: (n: ContextUsage) => act(async () => root.render(ContextMeter, { usage: n })) };
}

it("bar classifies categories by SDK kind, not by English name", async () => {
  const renamed = { ...usage, categories: [{ name: "Messages", tokens: 20654, kind: "used" as const }, { name: "Unused window", tokens: 941185, kind: "free" as const }] };
  const { el } = await render(renamed);
  el.querySelector<HTMLElement>('[data-testid="context-meter"]')!.click(); await settle();
  expect([...document.querySelectorAll('[data-testid="context-bar"] > span')].map((s) => s.getAttribute("title"))).toEqual(["Messages"]);
});

it("the store keeps the latest context_usage part outside the timeline", () => {
  let s = emptySession();
  s = applyEvent(s, { type: "event", sessionId: "s", seq: 1, part: { type: "context_usage", id: "context_usage", usage } });
  s = applyEvent(s, { type: "event", sessionId: "s", seq: 2, part: { type: "context_usage", id: "context_usage", usage: { ...usage, percentage: 4 } } });
  expect(s.contextUsage?.percentage).toBe(4);
  expect(timeline(s)).toEqual([]);
  expect(s.lastSeq).toBe(2);
});

it("the breakdown shows OpenCode's Context tab stats (input, output, cache read/write tokens, total cost) in 12px text", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const stats = { input: 1250, output: 300, cached: 5000, uncached: 1200, cacheWrite: 50, cost: 0.1234 };
  root.render(ContextMeter, { usage: usage, stats: stats }); await settle();
  unmount = () => (root.unmount(), el.remove());
  el.querySelector<HTMLElement>('[data-testid="context-meter"]')!.click(); await settle();
  const pop = document.querySelector<HTMLElement>('[data-testid="context-breakdown"]')!;
  const stat = [...pop.querySelectorAll('[data-testid="context-stats"] > div')].map((d) => d.textContent);
  expect(stat.map(squash)).toEqual(["Input tokens1,200", "Output tokens300", "Cache tokens (read/write)5,000 / 50", "Total cost$0.12"].map(squash));
  // A sum that misses some turns' cost says it is a lower bound.
  root.render(ContextMeter, { usage: usage, stats: { ...stats, costPartial: true } }); await settle();
  expect([...pop.querySelectorAll('[data-testid="context-stats"] > div')].at(-1)!.textContent?.replace(/\s+/g, "")).toBe("Total cost≥ $0.12".replace(/\s+/g, ""));
});

it("hover or focus shows OpenCode's context tooltip: tokens used / max, usage, cost (the narrow toolbar shows only the ring and percent)", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(ContextMeter, { usage: usage, stats: { input: 0, output: 0, cached: 0, uncached: 0, cacheWrite: 0, cost: 0.5 } }); await settle();
  unmount = () => (root.unmount(), el.remove());
  const meter = el.querySelector<HTMLElement>('[data-testid="context-meter"]')!;
  const tip = document.getElementById(meter.getAttribute("aria-describedby")!)!;
  expect(tip.getAttribute("role")).toBe("tooltip");
  expect([...tip.children].map((r) => squash(r.textContent))).toEqual(["Tokens25,815 / 1,000,000", "Usage3%", "Cost$0.50"].map(squash));
  // Shown on hover and keyboard focus, hidden while the breakdown is open; no native title on top of it.
  expect(tip.className).toMatch(/group-hover:/);
  expect(tip.className).toMatch(/group-has-focus-visible:/);
  expect(meter.hasAttribute("title")).toBe(false);
});
