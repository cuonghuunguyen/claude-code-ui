// @module-tag regression
// Trackpad and wheel on a Mermaid diagram: inline scroll goes to the page, pinch zooms about the pointer, fullscreen scroll pans.
import { WithContext, act, createRoot, h, settle, type Element as El } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SdMermaidChart from "./sd-mermaid-chart.svelte";
import { MarkdownRenderContext } from "./context.ts";

const SVG = '<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg"></svg>';
beforeEach(() => {
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
    constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
    observe() {
      this.cb([{ isIntersecting: true }]);
    }
    unobserve() {}
    disconnect() {}
  };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => (act(() => root?.unmount()), (document.body.innerHTML = "")));

async function mount(fullscreen: boolean) {
  const plugin = { getMermaid: () => ({ render: async () => ({ svg: SVG }) }) };
  const node: El = h(WithContext, {
    setup: () => MarkdownRenderContext.set({ components: {}, plugins: { mermaid: plugin } as never, controls: true, isAnimating: false, mode: "static", lineNumbers: true, codeBlockMaxHeight: 400, tableMaxHeight: 300 }),
    child: h(SdMermaidChart, { chart: "graph TD; A-->B", fullscreen }),
  });
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(node);
  await vi.waitFor(() => expect(el.querySelector('[data-streamdown="mermaid"]')).not.toBeNull());
  await settle();
  const frame = el.querySelector<HTMLElement>('[data-streamdown="mermaid"] > div')!;
  // jsdom has no layout: the frame is 400x200 at (0,0), so its centre is (200,100).
  frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200, right: 400, bottom: 200, x: 0, y: 0, toJSON() {} });
  Object.defineProperty(frame, "clientWidth", { value: 400 });
  const layer = () => frame.querySelector<HTMLElement>('[role="application"]')!;
  const transform = () => /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(layer().getAttribute("style") ?? "")!.slice(1).map(Number) as [number, number, number];
  return { frame, layer, transform };
}
const wheel = (frame: HTMLElement, init: WheelEventInit) => {
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  return act(() => void frame.dispatchEvent(e)).then(() => e);
};

it("inline: a plain wheel or two-finger scroll is left to the page and does not zoom", async () => {
  const { frame, transform } = await mount(false);
  const before = transform();
  for (const init of [{ deltaY: 4.5, deltaX: 1.25 }, { deltaY: 100 }, { deltaY: -3, deltaMode: 1 }]) {
    expect((await wheel(frame, init)).defaultPrevented).toBe(false);
  }
  expect(transform()).toEqual(before);
});

it("inline: a pinch (ctrl wheel) zooms in proportion to the pinch, about the pointer", async () => {
  const { frame, transform } = await mount(false);
  const [, , z0] = transform();
  const e = await wheel(frame, { ctrlKey: true, deltaY: -10, clientX: 100, clientY: 50 });
  expect(e.defaultPrevented).toBe(true);
  const [px, py, z1] = transform();
  expect(z1).toBeCloseTo(z0 * Math.exp(0.1), 5);
  // The diagram point under the pointer (100,50) stays under it.
  expect(100 - 200 - px).toBeCloseTo(z1 * ((100 - 200) / z0), 4);
  expect(50 - 100 - py).toBeCloseTo(z1 * ((50 - 100) / z0), 4);
  // A tiny pinch is a tiny step, not a fixed 10%.
  await wheel(frame, { ctrlKey: true, deltaY: -0.5, clientX: 100, clientY: 50 });
  expect(transform()[2] / z1).toBeCloseTo(Math.exp(0.005), 5);
});

it("fullscreen: two-finger scroll pans in both axes, a mouse wheel zooms", async () => {
  const { frame, transform } = await mount(true);
  let now = 1000;
  const spy = vi.spyOn(performance, "now").mockImplementation(() => now);
  const [, , z0] = transform();
  expect((await wheel(frame, { deltaX: 12.5, deltaY: 7.25 })).defaultPrevented).toBe(true);
  expect(transform()).toEqual([-12.5, -7.25, z0]);
  // A pause ends the gesture; the next one is a mouse wheel notch.
  now += 400;
  await wheel(frame, { deltaY: -100, clientX: 200, clientY: 100 });
  expect(transform()[2]).toBeGreaterThan(z0);
  spy.mockRestore();
});

it("fullscreen: the device is decided once per wheel gesture, so a fast flick with integer deltas never zooms mid-pan", async () => {
  const { frame, transform } = await mount(true);
  let now = 1000;
  const spy = vi.spyOn(performance, "now").mockImplementation(() => now);
  const [, , z0] = transform();
  await wheel(frame, { deltaX: 3.5, deltaY: 6.25 });
  now += 16;
  // A fast flick: integer deltaY of 100 or more, deltaX 0, same gesture. It pans.
  await wheel(frame, { deltaX: 0, deltaY: 120 });
  now += 16;
  await wheel(frame, { deltaX: 0, deltaY: 200 });
  expect(transform()).toEqual([-3.5, -6.25 - 120 - 200, z0]);
  // After a pause a new gesture starts: a notch of a mouse wheel zooms.
  now += 400;
  await wheel(frame, { deltaX: 0, deltaY: -100, clientX: 200, clientY: 100 });
  expect(transform()[2]).toBeGreaterThan(z0);
  // A line-mode event is a mouse even inside a pan gesture.
  now += 400;
  await wheel(frame, { deltaX: 1.5, deltaY: 2.5 });
  now += 16;
  const [, , z1] = transform();
  await wheel(frame, { deltaY: -3, deltaMode: 1, clientX: 200, clientY: 100 });
  expect(transform()[2]).toBeGreaterThan(z1);
  spy.mockRestore();
});

it("a Safari pinch gesture zooms about the pointer by its scale and is prevented, inline and fullscreen", async () => {
  for (const fullscreen of [false, true]) {
    const { frame, transform } = await mount(fullscreen);
    const [, , z0] = transform();
    const fire = (type: string, extra: object = {}) => {
      const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), extra);
      return act(() => void frame.dispatchEvent(e)).then(() => e);
    };
    expect((await fire("gesturestart")).defaultPrevented).toBe(true);
    const e = await fire("gesturechange", { scale: 1.5, clientX: 100, clientY: 50 });
    expect(e.defaultPrevented).toBe(true);
    const [px, py, z1] = transform();
    expect(z1).toBeCloseTo(z0 * 1.5, 5);
    expect(100 - 200 - px).toBeCloseTo(z1 * ((100 - 200) / z0), 4);
    expect(50 - 100 - py).toBeCloseTo(z1 * ((50 - 100) / z0), 4);
    // The scale is relative to the gesture start, not to the last event.
    await fire("gesturechange", { scale: 2, clientX: 100, clientY: 50 });
    expect(transform()[2]).toBeCloseTo(z0 * 2, 5);
    expect((await fire("gestureend")).defaultPrevented).toBe(true);
    await act(() => root?.unmount());
    document.body.innerHTML = "";
  }
});

it("no CSS transition runs while a wheel or gesture runs; it comes back when idle", async () => {
  const { frame, layer } = await mount(true);
  expect(layer().className).toContain("transition-transform");
  await wheel(frame, { ctrlKey: true, deltaY: -5, clientX: 200, clientY: 100 });
  expect(layer().className).not.toContain("transition-transform");
  await vi.waitFor(() => expect(layer().className).toContain("transition-transform"), { timeout: 1000 });
});
