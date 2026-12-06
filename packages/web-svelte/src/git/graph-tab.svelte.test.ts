// @module-tag user-visible
// Ported from packages/web/src/graph-tab.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import type { connect } from "@web/client.ts";
import GraphTab from "./graph-tab.svelte";
import { forgetRepoChoices, getRepoChoice, setRepoChoice } from "@web/repo-choice.ts";

window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as never;
Element.prototype.scrollTo = function (this: Element, o?: ScrollToOptions | number) {
  this.scrollTop = typeof o === "object" ? (o.top ?? 0) : 0;
  this.dispatchEvent(new Event("scroll"));
} as never;

// The list reports a size, so the virtualizer can compute scroll offsets.
const rect = Element.prototype.getBoundingClientRect;
Element.prototype.getBoundingClientRect = function (this: Element) {
  return this.getAttribute("role") === "listbox" ? ({ width: 400, height: 500, top: 0, left: 0, right: 400, bottom: 500, x: 0, y: 0, toJSON() {} } as DOMRect) : rect.call(this);
};
// jsdom has no layout: the list is as high as its rows say and 500px of it shows.
const isList = (e: Element) => e.getAttribute("role") === "listbox";
Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get() { return isList(this) ? Number.parseFloat((this.firstElementChild as HTMLElement).style.height) : 0; } });
Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get() { return isList(this) ? 500 : 0; } });
const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
afterEach(() => (forgetRepoChoices(), localStorage.clear(), (shown = false), act(() => root.render(null))));
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const hash = (i: number) => i.toString(16).padStart(40, "0");
type Req = { type: string; cwd?: string; [k: string]: unknown };
function fake(repos: object[] = [{ path: "/p/repo", rel: "repo", kind: "nested" }]) {
  const sent: Req[] = [];
  const request = vi.fn(async (m: Req) => {
    sent.push(m);
    if (m.type === "git.repos") return { repos };
    if (m.type === "git.log") return { log: { commits: [{ hash: hash(1), parents: [], author: "Ann", email: "a@x.test", time: 1_700_000_001, subject: "commit 1", refs: ["HEAD", "refs/heads/main"] }], more: false, branches: ["refs/heads/main"], refs: "s1", head: "refs/heads/main" } };
    if (m.type === "git.refs") return { refs: "s1" };
    return {};
  });
  return Object.assign({ request, onFsChanged: () => () => {} } as unknown as ReturnType<typeof connect>, { sent });
}
const noFiles: string[] = [];
// Getter props: a later mount only changes what changed (as a parent passing props one by one does), it does not touch the other props.
let theClient = $state.raw<ReturnType<typeof fake>>();
let theHidden = $state(false);
let theRepoKey = $state<string | undefined>();
let shown = false;
const mount = async (c: ReturnType<typeof fake>, hidden: boolean, repoKey: string | undefined = "/p") => {
  theClient = c;
  theHidden = hidden;
  theRepoKey = repoKey;
  if (!shown) {
    shown = true;
    root.render(GraphTab, {
      get client() { return theClient!; },
      cwd: "/p",
      get hidden() { return theHidden; },
      connected: true,
      openFiles: noFiles,
      seq: 0,
      get repoKey() { return theRepoKey; },
    });
  }
  await settle();
  await flush();
};

it("GH-396 asks git.repos for its own folder and shows the default repository's graph (exact)", async () => {
  const c = fake();
  await mount(c, false);
  expect(c.sent.find((m) => m.type === "git.repos")).toMatchObject({ cwd: "/p" });
  expect(c.sent.find((m) => m.type === "git.log")).toMatchObject({ cwd: "/p/repo", exact: true });
  expect(el.querySelector("[data-testid=graph-panel]")).not.toBeNull();
});

it("GH-396 hidden keeps the loaded list: no second git.log while hidden, none on return when the refs stamp is equal", async () => {
  const c = fake();
  await mount(c, false);
  await mount(c, true);
  expect(el.querySelector<HTMLElement>("[data-testid=graph-panel]")!.className).toContain("hidden");
  await mount(c, false);
  expect(c.sent.filter((m) => m.type === "git.log")).toHaveLength(1);
  expect(c.sent.filter((m) => m.type === "git.repos")).toHaveLength(1);
});

it("GH-396 a project with a nested repository: the tab shows the repository selector, and its choice is the project's saved one (repoKey) that the other graph and Changes read", async () => {
  const c = fake([
    { path: "/p", rel: ".", kind: "main" },
    { path: "/p/libs/lib", rel: "libs/lib", kind: "nested" },
  ]);
  await mount(c, false);
  const trigger = () => el.querySelector<HTMLElement>("[data-testid=repo-selector]");
  const lastLog = () => c.sent.filter((m) => m.type === "git.log").at(-1);
  expect(trigger()).not.toBeNull();
  expect(lastLog()).toMatchObject({ cwd: "/p", exact: true });
  trigger()!.click(); await settle();
  await flush();
  const option = [...document.querySelectorAll<HTMLElement>("[role=treeitem], [role=option], [role=menuitem], button")].find((e) => e.textContent?.includes("lib") && e !== trigger());
  expect(option).toBeDefined();
  option!.click(); await settle();
  await flush();
  expect(getRepoChoice("/p")).toBe("libs/lib");
  expect(lastLog()).toMatchObject({ cwd: "/p/libs/lib", exact: true });
  // A choice made elsewhere (the dock graph, Changes) under the same project key moves the tab.
  await setRepoChoice("/p", "."); await settle();
  await flush();
  expect(lastLog()).toMatchObject({ cwd: "/p", exact: true });
});
