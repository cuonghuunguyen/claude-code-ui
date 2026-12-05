// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import Host from "./file-links-host.svelte";

const MD = "Edit `src/a.ts:12` and `process.env`, see [the doc](docs/x.md#L3), [up](./y.md), [web](https://example.com/a) and [none](README).";
let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

async function render(open: ((p: string, l?: number) => void) | undefined, base?: { base: string; root: string }) {
  app = mount(Host, { target: document.body, props: { text: MD, open, base } });
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
  }
  return document.body;
}
const buttons = (el: ParentNode) => [...el.querySelectorAll<HTMLButtonElement>("button[title='Open in file dialog']")];

it("inline code and relative links that are file references become buttons that call the handler with path and line; other code and links stay as they are", async () => {
  const open = vi.fn();
  const el = await render(open);
  const b = buttons(el);
  expect(b.map((x) => x.textContent)).toEqual(["src/a.ts:12", "the doc", "up", "none"]);
  b[0]!.click();
  expect(open).toHaveBeenLastCalledWith("/w/src/a.ts", 12);
  b[1]!.click();
  expect(open).toHaveBeenLastCalledWith("/w/docs/x.md", 3);
  b[2]!.click();
  expect(open).toHaveBeenLastCalledWith("/w/y.md", undefined);
  expect([...el.querySelectorAll("code")].map((c) => c.textContent)).toEqual(["process.env"]);
  expect([...el.querySelectorAll("[data-streamdown=link]")].map((l) => l.textContent)).toEqual(["web"]);
});

it("without a provider the same markdown is plain code and no file buttons", async () => {
  const el = await render(undefined);
  expect(buttons(el)).toHaveLength(0);
  expect([...el.querySelectorAll("code")].map((c) => c.textContent)).toContain("src/a.ts:12");
});

it("a FileBaseContext resolves relative references from the markdown file's folder", async () => {
  const open = vi.fn();
  const el = await render(open, { base: "/w/docs", root: "/w" });
  buttons(el).at(-2)!.click();
  expect(open).toHaveBeenLastCalledWith("/w/docs/y.md", undefined);
});
