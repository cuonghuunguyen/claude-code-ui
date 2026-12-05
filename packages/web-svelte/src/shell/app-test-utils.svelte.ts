// A render helper for the tests of the whole shell (port of packages/web/src/app.test.tsx 1-133). The fake daemon is in app-fake-daemon.ts.
import { flushSync, mount, unmount } from "svelte";
import AppRoot from "./app-root.svelte";
import { screen } from "./app-fake-daemon.ts";

export * from "./app-fake-daemon.ts";

Element.prototype.scrollIntoView ??= () => {};

window.matchMedia = ((query: string) => ({
  // Live like a real MediaQueryList.
  get matches() {
    return /min-width: (\d+)px/.test(query) ? screen.width >= +/min-width: (\d+)px/.exec(query)![1]! : false;
  },
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

/** Mounts the app into the document; `unmount()` tears it down. */
export function renderApp() {
  const el = document.body.appendChild(document.createElement("div"));
  const app = mount(AppRoot, { target: el });
  flushSync();
  return {
    el,
    unmount() {
      void unmount(app);
      el.remove();
    },
  };
}

/** Lets timers, microtasks and the effects they trigger run. */
export const settle = async (ms = 40) => {
  flushSync();
  await new Promise((r) => setTimeout(r, ms));
  flushSync();
};
export const tabIds = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>('[data-testid="tab-strip"] [data-testid="tab"]')].map((t) => t.dataset.tabId);
export const toast = (el: ParentNode) => el.querySelector<HTMLElement>('[data-testid="toast"]');
export const press = async (init: KeyboardEventInit, target: EventTarget = document.body) => {
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  await settle(0);
};
