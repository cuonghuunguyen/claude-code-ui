// @vitest-environment jsdom
// @module-tag user-visible
import { act, createRoot } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import InterruptedToast from "./interrupted-toast.svelte";

// GH-1287: the toast lists every interrupted session; Resume acts on one row, Dismiss hides the toast.
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

it("lists one row per session; Resume calls onResume(id); Dismiss calls onDismiss", () => {
  const onResume = vi.fn();
  const onDismiss = vi.fn();
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  act(() => root!.render(InterruptedToast, { items: [{ id: "a", title: "First" }, { id: "b", title: "Second", where: "box" }], onResume, onOpen: vi.fn(), onDismiss }));
  expect(document.querySelectorAll("[data-testid=interrupted-row]")).toHaveLength(2);
  expect(document.querySelector("[data-testid=interrupted-toast]")?.textContent).toContain("Interrupted by a restart");
  act(() => document.querySelectorAll<HTMLElement>("[data-testid=interrupted-row-resume]")[1]!.click());
  expect(onResume).toHaveBeenCalledWith("b");
  act(() => document.querySelector<HTMLElement>("[data-testid=interrupted-toast-dismiss]")!.click());
  expect(onDismiss).toHaveBeenCalledTimes(1);
});
