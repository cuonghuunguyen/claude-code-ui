// Helpers of the shell controllers (docs: development-docs/GH-1153/shell-design.md 1.2, 1.3).
import { untrack } from "svelte";
import { pageFocusedNow } from "@web/app-shell.ts";

/** React `useEffect(fn, deps)`: runs when a signal read by `deps` changes (and once at start); `fn` runs untracked and may return a cleanup. */
export function watch(deps: () => unknown, fn: () => void | (() => void)) {
  $effect(() => {
    deps();
    return untrack(fn);
  });
}

/** The last defined value of `get`, kept while it is undefined (a render-phase `if (x) last.current = x`). */
export function sticky<T>(get: () => T | undefined): { readonly current: T | undefined } {
  let last: T | undefined;
  const d = $derived.by(() => (last = get() ?? last));
  // A render-phase assignment runs every render: read it eagerly, or a value seen while nobody reads `current` is lost.
  $effect.pre(() => void d);
  return {
    get current() {
      return d;
    },
  };
}

/** `get` with content equality: while `same(previous, next)` the previous value stays (what the sidebar rows read). */
export function stable<T>(get: () => T, same: (a: T, b: T) => boolean): { readonly current: T } {
  let prev: T | undefined;
  let has = false;
  const d = $derived.by(() => {
    const next = get();
    if (has && same(prev as T, next)) return prev as T;
    prev = next;
    has = true;
    return next;
  });
  return {
    get current() {
      return d;
    },
  };
}

/** True while this page is visible and has the focus: the only case in which a session counts as seen. */
export function pageFocused(): { readonly current: boolean } {
  let focused = $state(pageFocusedNow());
  $effect(() => {
    const update = () => (focused = pageFocusedNow());
    const events = ["focus", "blur", "visibilitychange"] as const;
    events.forEach((e) => window.addEventListener(e, update));
    return () => events.forEach((e) => window.removeEventListener(e, update));
  });
  return {
    get current() {
      return focused;
    },
  };
}

/** Attachment: moves the element into `host()` (a React `createPortal`) and removes it on teardown. */
export const portal = (host: () => Element | null | undefined) => (el: Element) => {
  const h = host();
  if (!h) return;
  h.appendChild(el);
  return () => el.remove();
};

/** Runs `attempt` on the next frame, and again on each following one (up to `frames`) while it returns false (a focus that waits for its element). */
export function raf(attempt: () => boolean | void, frames = 0) {
  const step = (left: number) => {
    if (attempt() !== false) return;
    if (left > 0) requestAnimationFrame(() => step(left - 1));
  };
  requestAnimationFrame(() => step(frames));
}
