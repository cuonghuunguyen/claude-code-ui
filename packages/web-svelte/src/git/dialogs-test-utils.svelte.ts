// Helpers of the commit box, conflict banner, stash, cleanup and create-worktree tests.
import { flushSync, mount, unmount, type Component } from "svelte";

/** Lets pending promises and effects run, then flushes the DOM. */
export const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
  }
};

/** Mounts `component` with reactive props: `view.props.x = y` re-renders. */
export function render<P extends Record<string, unknown>>(component: Component<any>, props: P) {
  const reactive = $state(props) as P;
  const app = mount(component, { target: document.body, props: reactive });
  flushSync();
  let mounted = true;
  return {
    props: reactive,
    unmount: () => {
      if (mounted) unmount(app);
      mounted = false;
      document.body.innerHTML = "";
    },
  };
}

export const q = <T extends HTMLElement = HTMLElement>(id: string, from: ParentNode = document) => from.querySelector<T>(`[data-testid="${id}"]`);
export const click = async (el: HTMLElement | null | undefined) => {
  el!.click();
  await settle();
};
export const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement | null, value: string) => {
  el!.value = value;
  el!.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
