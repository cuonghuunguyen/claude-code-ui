// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it } from "vitest";
import type { ContextUsage } from "@claude-ui/protocol";
import type { Totals } from "@web/status-totals.ts";
import ContextMeter from "./context-meter.svelte";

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

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

function render(props: { usage: ContextUsage; stats?: Totals }) {
  const state = $state(props);
  app = mount(ContextMeter, { target: document.body, props: state });
  flushSync();
  return state;
}
const meter = () => document.querySelector<HTMLElement>('[data-testid="context-meter"]')!;
const open = async () => {
  meter().click();
  flushSync();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
const pop = () => document.querySelector<HTMLElement>('[data-testid="context-breakdown"]')!;

it("shows used / max tokens and percent, full numbers in its label; the ring uses the OpenCode ring tokens", () => {
  render({ usage });
  expect(meter().textContent!.replace(/\s+/g, " ").trim()).toBe("25.8K / 1M · 3%");
  expect(meter().getAttribute("aria-label")).toBe("Context window: 25,815 of 1,000,000 tokens (3%), show breakdown");
  const [track, progress] = document.querySelectorAll("circle");
  expect(track!.getAttribute("class")).toContain("stroke-ring-track");
  expect(progress!.getAttribute("class")).toContain("stroke-ring-progress");
});

it("click shows the per-category breakdown: tokens and share of the window, used categories in the bar", async () => {
  render({ usage });
  await open();
  expect(pop().textContent).toContain("25,815 / 1,000,000 tokens · 3%");
  expect([...pop().querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, ""))).toEqual(["Systemtools5,1610.5%", "Messages20,6542.1%", "Autocompactbuffer33,0003.3%", "Freespace941,18594.1%"]);
  expect([...pop().querySelectorAll('[data-testid="context-bar"] > span')].map((s) => s.getAttribute("title"))).toEqual(["System tools", "Messages"]);
});

it("a category keeps its colour when another category is absent (colour by name, not list position)", async () => {
  const colors = async (u: ContextUsage) => {
    render({ usage: u });
    await open();
    const got = Object.fromEntries([...document.querySelectorAll<HTMLElement>('[data-testid="context-bar"] > span')].map((s) => [s.title, s.style.background]));
    unmount(app!);
    app = undefined;
    document.body.innerHTML = "";
    return got;
  };
  const a = await colors(usage);
  const b = await colors({ ...usage, categories: [{ name: "MCP tools", tokens: 900, kind: "used" as const }, ...usage.categories] });
  expect(b["Messages"]).toBe(a["Messages"]);
  expect(b["System tools"]).toBe(a["System tools"]);
  expect(new Set(Object.values(b)).size).toBe(3);
});

it("follows a new usage (next turn, compaction)", () => {
  const state = render({ usage });
  state.usage = { ...usage, totalTokens: 3760, percentage: 0 };
  flushSync();
  expect(meter().textContent!.replace(/\s+/g, " ").trim()).toBe("3.8K / 1M · 0%");
});

it("the breakdown shows the Context tab stats; a partial cost sum is a lower bound", async () => {
  const stats: Totals = { input: 1250, output: 300, cached: 5000, uncached: 1200, cacheWrite: 50, cost: 0.1234 };
  const state = render({ usage, stats });
  await open();
  const rows = () => [...pop().querySelectorAll('[data-testid="context-stats"] > div')].map((d) => d.textContent!.replace(/\s+/g, " ").trim());
  expect(rows()).toEqual(["Input tokens 1,200", "Output tokens 300", "Cache tokens (read/write) 5,000 / 50", "Total cost $0.12"]);
  state.stats = { ...stats, costPartial: true };
  flushSync();
  expect(rows().at(-1)).toBe("Total cost ≥ $0.12");
});

it("hover or focus shows the context tooltip: tokens used / max, usage, cost; no native title", () => {
  render({ usage, stats: { input: 0, output: 0, cached: 0, uncached: 0, cacheWrite: 0, cost: 0.5 } });
  const tip = document.getElementById(meter().getAttribute("aria-describedby")!)!;
  expect(tip.getAttribute("role")).toBe("tooltip");
  expect([...tip.children].map((r) => r.textContent!.replace(/\s+/g, " ").trim())).toEqual(["Tokens 25,815 / 1,000,000", "Usage 3%", "Cost $0.50"]);
  expect(tip.className).toMatch(/group-hover:/);
  expect(tip.className).toMatch(/group-has-focus-visible:/);
  expect(meter().hasAttribute("title")).toBe(false);
});
