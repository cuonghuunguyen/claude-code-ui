// @module-tag user-visible
// Ported from packages/web/src/repo-selector.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import type { GitRepo } from "@claude-ui/protocol";
import { afterEach, expect, it, vi } from "vitest";
import RepoSelector from "./repo-selector.svelte";

let narrow = false;
window.matchMedia = ((query: string) => ({
  get matches() {
    return narrow && query.includes("48rem");
  },
  media: query,
  addEventListener() {},
  removeEventListener() {},
})) as never;

const R = (rel: string, kind: GitRepo["kind"], parent?: string, extra: Partial<GitRepo> = {}): GitRepo => ({ path: rel ? `/p/${rel}` : "/p", rel, kind, ...(parent && { parent }), branch: "main", ...extra });
const main = R("", "main");
const sub = R("libs/lib", "submodule", "/p", { branch: "a4a3b80" });
const inner = R("tools/inner", "nested", "/p");
const deep = R("tools/inner/deep", "submodule", "/p/tools/inner");
const list = [main, sub, inner, deep];

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(async () => {
  root.render(null); await settle();
  narrow = false;
});
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
async function show(p: Partial<Parameters<typeof RepoSelector>[0]> = {}) {
  const onSelect = vi.fn();
  root.render(RepoSelector, { list: list, selected: sub, onSelect: onSelect, ...p }); await settle();
  return onSelect;
}
const trigger = () => el.querySelector<HTMLElement>("[data-testid=repo-selector]")!;
const open = async () => (await act(async () => trigger().click()), await flush());
const rows = () => [...document.querySelectorAll<HTMLElement>("[role=treeitem]")];
const key = (k: string, target: Element = document.activeElement!) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));

const many = (n: number) => [main, ...Array.from({ length: n }, (_, i) => R(`m${i}`, "nested", "/p"))];

// "tree": the focus is on a tree row; "filter field": the list is long enough for the filter, which has the focus.
const FIELDS = [
  ["tree", {}],
  ["filter field", { list: many(11), selected: main }],
] as const;

it.each(FIELDS)("Escape in the %s closes the selector and focus returns to the trigger", async (name, props) => {
  await show(props);
  await open();
  const input = document.querySelector<HTMLInputElement>("[data-testid=repo-filter]");
  if (name === "filter field") expect(document.activeElement).toBe(input);
  await key("Escape", name === "filter field" ? input! : undefined);
  await flush();
  expect(document.querySelector("[role=tree]")).toBeNull();
  expect(document.activeElement).toBe(trigger());
});

it.each(FIELDS)("←/→ in the %s do not reach the document listener", async (name, props) => {
  await show(props);
  await open();
  const input = document.querySelector<HTMLInputElement>("[data-testid=repo-filter]");
  const seen = vi.fn();
  document.addEventListener("keydown", seen);
  const target = name === "filter field" ? input! : undefined;
  await key("ArrowLeft", target);
  if (name === "tree") await key("ArrowRight", target);
  document.removeEventListener("keydown", seen);
  expect(seen).not.toHaveBeenCalled();
});

