// @module-tag user-visible
// Ported from packages/web/src/toast.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { collapse, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Toast from "./toast.svelte";
import ToastTestRegion from "./toast-test-region.svelte";

const reduced = (on: boolean) => (window.matchMedia = ((q: string) => ({ matches: on && q.includes("reduce"), media: q })) as never);
const el = document.createElement("div");
const onClose = vi.fn();
const toast = () => el.querySelector<HTMLElement>('[data-testid="toast"]')!;
beforeEach(() => {
  vi.useFakeTimers();
  reduced(false);
  onClose.mockClear();
  document.body.append(el);
});
const roots: ReturnType<typeof createRoot>[] = [];
const open = () => {
  const r = createRoot(el);
  roots.push(r);
  return r;
};
afterEach(() => {
  for (const r of roots.splice(0)) r.unmount();
  vi.useRealTimers();
  el.remove();
});
async function mount() {
  const root = open();
  root.render(Toast, { message: "hi", onClose: onClose }); await settle();
  return root;
}

it("two toasts at once stack in one region instead of covering each other (GH-158)", async () => {
  const root = open();
  root.render(ToastTestRegion, { onClose }); await settle();
  const region = el.querySelector('[data-testid="toast-region"]')!;
  expect(region.className).toContain("flex-col-reverse");
  expect(region.className).toContain("gap-2");
  expect(region.querySelectorAll('[data-testid="toast"], [data-testid="stale-toast"]')).toHaveLength(2);
  expect(region.className).toContain("pointer-events-none");
  expect(toast().className).toContain("pointer-events-auto");
});

it("slides and fades in, and out before it closes (280ms transform, 160ms opacity; none under reduced motion)", async () => {
  await mount();
  expect(toast().className).toContain("motion-reduce:transition-none");
  expect(toast().dataset.state).toBe("closed");
  await vi.advanceTimersByTime(20); await settle();
  expect(toast().dataset.state).toBe("open");
  el.querySelector<HTMLElement>("button")!.click(); await settle();
  expect(toast().dataset.state).toBe("closed");
  expect(onClose).not.toHaveBeenCalled();
  await vi.advanceTimersByTime(280); await settle();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("closes at once under prefers-reduced-motion", async () => {
  reduced(true);
  await mount();
  el.querySelector<HTMLElement>("button")!.click(); await settle();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("closes itself after 5 s", async () => {
  await mount();
  await vi.advanceTimersByTime(5000 + 280); await settle();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("an action button (Undo) runs its callback and closes the toast, at once under reduced motion", async () => {
  reduced(true);
  const run = vi.fn();
  const root = open();
  root.render(Toast, { message: "Closed Fix login", action: { label: "Undo", onClick: run }, onClose: onClose }); await settle();
  const undo = [...toast().querySelectorAll("button")].find((b) => collapse(b.textContent) === "Undo")!;
  undo.click(); await settle();
  expect(run).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
});

it("a toast replaced while it leaves does not close the next one", async () => {
  const first = vi.fn();
  const root = open();
  root.render(Toast, { message: "a", action: { label: "Undo", onClick: () => {} }, onClose: first }); await settle();
  toast().querySelector<HTMLElement>('[aria-label="Dismiss"]')!.click(); await settle();
  root.render(null); // key="1" -> key="2": the first toast unmounts, the second mounts
  root.render(Toast, { message: "b", onClose: onClose }); await settle();
  await vi.advanceTimersByTime(300); await settle();
  expect(first).not.toHaveBeenCalled();
});

it("the 5 s timer waits while the toast has the pointer or the focus (the Undo button), then runs again", async () => {
  const root = open();
  root.render(Toast, { message: "Closed x", action: { label: "Undo", onClick: () => {} }, onClose: onClose }); await settle();
  const undo = [...toast().querySelectorAll("button")].find((b) => collapse(b.textContent) === "Undo")!;
  undo.focus(); await settle();
  await vi.advanceTimersByTime(8000); await settle();
  expect(onClose).not.toHaveBeenCalled();
  undo.blur(); await settle();
  await vi.advanceTimersByTime(4000); await settle();
  expect(onClose).not.toHaveBeenCalled();
  await vi.advanceTimersByTime(2000); await settle();
  expect(onClose).toHaveBeenCalled();
  onClose.mockClear();
  root.render(null); // key="2": a new toast
  root.render(Toast, { message: "again", onClose: onClose }); await settle();
  // React synthesized onPointerEnter from pointerover; a browser fires pointerenter itself.
  toast().dispatchEvent(new PointerEvent("pointerenter")); await settle();
  await vi.advanceTimersByTime(8000); await settle();
  expect(onClose).not.toHaveBeenCalled();
});

it("a toast that is closing stays closing when the pointer leaves during its exit", async () => {
  const root = open();
  root.render(Toast, { message: "x", onClose: onClose }); await settle();
  await vi.advanceTimersByTime(20); await settle();
  toast().dispatchEvent(new PointerEvent("pointerenter")); await settle();
  toast().querySelector<HTMLElement>('[aria-label="Dismiss"]')!.click(); await settle();
  expect(toast().dataset.state).toBe("closed");
  toast().dispatchEvent(new PointerEvent("pointerleave")); await settle();
  await vi.advanceTimersByTime(20); await settle();
  expect(toast().dataset.state).toBe("closed");
});
