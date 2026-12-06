// Helpers of the config dialog tests (mcp, plugins, skills, shells): not a test file itself.
import { flushSync } from "svelte";

/** Lets pending promises, microtasks and Svelte effects run. */
export async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
  }
}

/** A closed dialog leaves the DOM on the next animation frame (bits-ui presence exit), not within `settle`'s macrotasks. */
export async function closed() {
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  await settle();
}

export const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
export const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
export const click = async (el: Element | null | undefined) => {
  (el as HTMLElement).click();
  await settle();
};
export const type = async (el: HTMLElement, v: string) => {
  (el as HTMLInputElement | HTMLTextAreaElement).value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
/** A shown prompt box: the dialog returns the focus to it on close (jsdom has no layout: offsetParent is null). */
export function addPrompt() {
  const prompt = document.createElement("textarea");
  prompt.setAttribute("aria-label", "Prompt");
  prompt.setAttribute("data-prompt", "");
  Object.defineProperty(prompt, "offsetParent", { get: () => document.body });
  document.body.append(prompt);
  return prompt;
}
