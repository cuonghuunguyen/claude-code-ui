// Test helpers for the Open project dialog tests: mounts the dialog with reactive props.
import { flushSync, mount, tick, unmount } from "svelte";
import type { FsEntry } from "@claude-ui/protocol";
import { vi } from "vitest";
import OpenProjectDialog from "./open-project.svelte";

export const tree: Record<string, string[]> = { "/home/u": ["claude-ui", "api", ".git", "notes.txt"], "/home/u/claude-ui": ["packages", "docs"] };
export const list = vi.fn(async (path?: string): Promise<FsEntry[]> => {
  if (!path) return [{ name: "/home/u", path: "/home/u", isDir: true }];
  const names = tree[path];
  if (!names) throw new Error("ENOENT");
  return names.map((name) => ({ name, path: `${path}/${name}`, isDir: !name.includes(".txt") }));
});

let app: ReturnType<typeof mount> | undefined;
export const cleanup = () => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
};
export const settle = async (ms = 30) => (await tick(), await new Promise((r) => setTimeout(r, ms)), flushSync());
export const q = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
export const click = async (el: Element | null) => (el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })), await settle());
export const typeInto = async (el: HTMLInputElement | null, v: string) => {
  el!.value = v;
  el!.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
};
export const key = async (el: Element | null, k: string, init: KeyboardEventInit = {}) => (el!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init })), await settle());

/** Mounts the dialog open; `props` is reactive: assign to it to re-render with other sides etc. */
export async function render(over: Record<string, unknown> = {}) {
  localStorage.clear();
  const props = $state<Record<string, unknown>>({ open: true, onOpenChange: () => {}, list, onPick: vi.fn(async () => {}), ...over });
  app = mount(OpenProjectDialog, { target: document.body, props: props as never });
  await settle();
  return props;
}
