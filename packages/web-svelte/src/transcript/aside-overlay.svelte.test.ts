// @module-tag user-visible
import { afterEach, expect, it } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import type { Rect } from "@web/aside.ts";
import Host from "./aside-overlay-host.svelte";

let stop = () => {};
afterEach(() => {
  stop();
  document.body.innerHTML = "";
});
const phoneQuery = (phone: boolean) => (window.matchMedia = ((q: string) => ({ matches: phone && q.includes("40rem"), addEventListener() {}, removeEventListener() {} })) as never);
const h: { calls: string[]; out: { rect: Rect } } = { calls: [], out: { rect: { x: 0, y: 0, w: 0, h: 0 } } };
const render = () => {
  const el = document.body.appendChild(document.createElement("div"));
  const app = mount(Host, { target: el, props: h });
  flushSync();
  stop = () => void unmount(app);
  return el;
};
const ptr = (target: Element, type: string, x: number, y: number) => {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  flushSync();
};

it("renders a non-modal dialog with the title, Read-only badge and a body that scrolls instead of clipping; dragging the header moves it; Minimize shows a chip and the chip restores it; Keep as session and Close call their handlers, pointer down raises", () => {
  phoneQuery(false);
  h.calls = [];
  const el = render();
  const d = el.querySelector("[role=dialog]")!;
  expect(d.getAttribute("aria-modal")).toBe("false");
  expect(d.getAttribute("aria-label")).toBe("Aside: why?");
  expect(d.textContent).toContain("Read-only");
  expect(d.textContent).toContain("body");
  expect((d as HTMLElement).style.left).toBe("100px");
  expect(el.querySelector("[role=dialog] > div")!.className).toContain("overflow-y-auto");
  const handle = el.querySelector("[data-aside-handle]")!;
  ptr(handle, "pointerdown", 300, 120);
  ptr(handle, "pointermove", 100, 220);
  ptr(handle, "pointerup", 100, 220);
  expect(h.out.rect, "after drag").toMatchObject({ x: -100, y: 200 });
  expect((el.querySelector("[role=dialog]") as HTMLElement).style.left).toBe("-100px");
  expect([...el.querySelectorAll("[data-aside-resize]")].map((x) => x.getAttribute("data-aside-resize")).sort()).toEqual(["e", "n", "ne", "nw", "s", "se", "sw", "w"]);
  const west = el.querySelector("[data-aside-resize=w]")!;
  ptr(west, "pointerdown", 0, 0);
  ptr(west, "pointermove", -50, 0);
  ptr(west, "pointerup", -50, 0);
  expect(h.out.rect, "after resize from the left edge").toEqual({ x: -150, y: 200, w: 450, h: 300 });
  (el.querySelector("[aria-label='Minimize aside']") as HTMLElement).click();
  flushSync();
  expect(el.querySelector("[role=dialog]")).toBeNull();
  const chip = el.querySelector("[data-aside-chip]") as HTMLElement;
  expect(chip.textContent).toContain("Aside: why?");
  chip.click();
  flushSync();
  expect(el.querySelector("[role=dialog]")).not.toBeNull();
  h.calls = [];
  [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Keep as session")!.click();
  (el.querySelector("[aria-label='Close aside']") as HTMLElement).click();
  ptr(el.querySelector("[role=dialog]")!, "pointerdown", 1, 1);
  expect(h.calls).toEqual(["keep", "close", "focus"]);
});

it("on a phone the title has a row of its own, so the question is truncated only at its end; it fills the viewport and cannot be dragged", () => {
  phoneQuery(true);
  const el = render();
  const title = [...el.querySelectorAll("header span")].find((s) => s.textContent === "Aside: why?")!;
  expect(title.className).toContain("max-md:basis-full");
  expect(el.querySelector("header")!.className).toContain("max-md:flex-wrap");
  expect(el.querySelector("[data-aside-resize]")).toBeNull();
  const d = el.querySelector("[role=dialog]") as HTMLElement;
  expect(d.className).toContain("inset-0");
  expect(d.style.left).toBe("");
  const before = { ...h.out.rect };
  ptr(el.querySelector("[data-aside-handle]")!, "pointerdown", 10, 10);
  ptr(el.querySelector("[data-aside-handle]")!, "pointermove", 50, 50);
  expect(h.out.rect).toEqual(before);
});
