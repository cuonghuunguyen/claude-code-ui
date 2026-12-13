// Helpers shared by the Settings part tests.
import { flushSync, mount, unmount, type Component } from "svelte";

/** Lets pending promises and effects run, then flushes the DOM. */
export const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
  }
};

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

export const q = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
export const byText = (text: string, sel = "button") => [...document.querySelectorAll<HTMLElement>(sel)].find((b) => b.textContent?.trim() === text);

export const typeInto = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
};

/** Opens a Select with Enter on its trigger (jsdom has no usable pointer sequence for bits-ui). */
export const openSelect = async (trigger: HTMLElement) => {
  trigger.focus();
  trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await settle();
};
/** Picks an item of an open Select. */
export const pickItem = async (item: HTMLElement) => {
  item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  item.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  item.click();
  await settle();
};
