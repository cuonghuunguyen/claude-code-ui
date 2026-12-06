// @module-tag user-visible
// Ported from packages/web/src/repo-choice.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { settle } from "@/lib/test-root.svelte.ts";
import type { GitRepo } from "@claude-ui/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { forgetRepoChoices, getRepoChoice, repoLabel, repoProjectKey, resolveRepoChoice, selectorVisible, setRepoChoice, subscribeRepoChoice, type RepoList } from "@web/repo-choice.ts";
import { repoChoice, selectedRepo } from "@/lib/runes/repo-choice.svelte.ts";

const KEY = "claude-ui.repoChoice";
const r = (rel: string, kind: GitRepo["kind"], extra: Partial<GitRepo> = {}): GitRepo => ({ path: rel ? `/p/${rel}` : "/p", rel, kind, ...(kind !== "main" && { parent: "/p" }), ...extra });
const main = r("", "main");
const sub = r("libs/lib", "submodule");

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  forgetRepoChoices();
});

it("resolveRepoChoice returns the stored rel when listed and usable", () => {
  expect(resolveRepoChoice([main, sub], "libs/lib")).toBe(sub);
});

it("resolveRepoChoice falls back to own when the stored rel is outsideRoots or missing", () => {
  expect(resolveRepoChoice([main, sub], "x")).toBe(main);
  expect(resolveRepoChoice([main, { ...sub, outsideRoots: true }], "libs/lib")).toBe(main);
});

it("resolveRepoChoice without own falls back to the first usable root", () => {
  const list = [r("api", "nested", { outsideRoots: true }), r("web", "nested")];
  expect(resolveRepoChoice(list, undefined)?.rel).toBe("web");
  expect(resolveRepoChoice(list, "")?.rel).toBe("web");
});

it("resolveRepoChoice of an empty list is undefined", () => {
  expect(resolveRepoChoice([], "a")).toBeUndefined();
  expect(resolveRepoChoice([{ ...main, outsideRoots: true }], undefined)).toBeUndefined();
});

it("selectorVisible: 2+ repositories, or no main entry; hidden for only own", () => {
  expect(selectorVisible([])).toBe(false);
  expect(selectorVisible([main])).toBe(false);
  expect(selectorVisible([main, sub])).toBe(true);
  expect(selectorVisible([r("web", "nested")])).toBe(true);
});

it("storage blocked: getItem/setItem throw, the choice lasts in memory", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(getRepoChoice("/p")).toBeUndefined();
  expect(() => setRepoChoice("/p", "libs/lib")).not.toThrow();
  expect(getRepoChoice("/p")).toBe("libs/lib");
});

it("setItem failing while getItem works keeps the choice in memory for the session", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  setRepoChoice("/p", "libs/lib");
  expect(getRepoChoice("/p")).toBe("libs/lib");
  setRepoChoice("/q", "web");
  expect(getRepoChoice("/p")).toBe("libs/lib");
  expect(getRepoChoice("/q")).toBe("web");
});

it("a storage event after a failed write reads the other tab's value", () => {
  const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  const un = subscribeRepoChoice(() => {});
  setRepoChoice("/p", "libs/lib");
  expect(getRepoChoice("/p")).toBe("libs/lib");
  set.mockRestore();
  localStorage.setItem(KEY, JSON.stringify({ "/p": "web" }));
  window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
  expect(getRepoChoice("/p")).toBe("web");
  un();
});

it("a storage event keeps this tab's unsaved choices of other projects and takes the other tab's values", () => {
  const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  const un = subscribeRepoChoice(() => {});
  setRepoChoice("/p", "libs/lib");
  setRepoChoice("/q", "web");
  set.mockRestore();
  localStorage.setItem(KEY, JSON.stringify({ "/p": "api", "/r": "x" }));
  window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
  expect(getRepoChoice("/p")).toBe("api");
  expect(getRepoChoice("/q")).toBe("web");
  expect(getRepoChoice("/r")).toBe("x");
  un();
});

it("repoLabel: rel for nested and submodules, folder name for the own repository and one above the cwd", () => {
  expect(repoLabel(r("libs/lib", "submodule"))).toBe("libs/lib");
  expect(repoLabel({ path: "/home/u/demo", rel: "", kind: "main" })).toBe("demo");
  expect(repoLabel({ path: "/home/u", rel: "../..", kind: "main" })).toBe("u");
  expect(repoLabel({ path: "/home/u", rel: "..", kind: "main" })).toBe("u");
  expect(repoLabel({ path: "/p/x", rel: "..cache", kind: "nested" })).toBe("..cache");
});

it("a choice survives a reload (page memory forgotten) and belongs to its project only", () => {
  setRepoChoice("/p", "libs/lib");
  forgetRepoChoices();
  expect(getRepoChoice("/p")).toBe("libs/lib");
  expect(getRepoChoice("/q")).toBeUndefined();
  expect(resolveRepoChoice([main, sub], getRepoChoice("/p"))).toBe(sub);
});

it("a corrupt stored value reads as no choice", () => {
  localStorage.setItem(KEY, "[1");
  expect(getRepoChoice("/p")).toBeUndefined();
  localStorage.setItem(KEY, '{"/p":1}');
  expect(getRepoChoice("/p")).toBeUndefined();
  localStorage.setItem(KEY, '{"/p":"a","/q":2}');
  expect(getRepoChoice("/p")).toBe("a");
});

const el = document.createElement("div");
document.body.append(el);
const stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
  el.replaceChildren();
});
const text = (id: string) => el.querySelector(`[data-id=${id}]`)!.textContent;

it("two components of one project update together; another project keeps its choice", async () => {
  for (const [k, id] of [["/p", "a"], ["/p", "b"], ["/q", "c"]] as const) {
    const i = document.createElement("i");
    i.dataset.id = id;
    el.append(i);
    stops.push(
      $effect.root(() => {
        const choice = repoChoice(() => k);
        $effect(() => void (i.textContent = choice.current ?? "-"));
      }),
    );
  }
  await settle();
  setRepoChoice("/p", "libs/lib"); await settle();
  expect([text("a"), text("b"), text("c")]).toEqual(["libs/lib", "libs/lib", "-"]);
});

function sel(props: { repos?: RepoList; cwd: string }) {
  let s!: ReturnType<typeof selectedRepo>;
  const i = document.createElement("i");
  el.append(i);
  stops.push(
    $effect.root(() => {
      s = selectedRepo(
        () => props.repos,
        () => props.cwd,
      );
      $effect(() => {
        i.setAttribute("data-repo", s.repo?.rel ?? "none");
        i.setAttribute("data-target", s.target === undefined ? "undef" : s.target === null ? "null" : s.target.dir);
      });
    }),
  );
  return i;
}
const attr = (a: string) => el.querySelector("i")!.getAttribute(a);

it("useSelectedRepo target: undefined for null/undefined list, null for [], dir from repoDir", async () => {
  const props = $state<{ repos?: RepoList; cwd: string }>({ cwd: "/p" });
  sel(props);
  await settle();
  expect(attr("data-target")).toBe("undef");
  props.repos = { list: null, projectKey: "/p" }; await settle();
  expect(attr("data-target")).toBe("undef");
  props.repos = { list: [], projectKey: "/p" }; await settle();
  expect(attr("data-target")).toBe("null");
  setRepoChoice("/p", "libs/lib");
  props.repos = { list: [main, sub], projectKey: "/p" }; await settle();
  expect(attr("data-target")).toBe("/p/libs/lib");
});

it("an unresolvable stored value is kept", async () => {
  setRepoChoice("/p", "libs/lib");
  const before = localStorage.getItem(KEY);
  sel({ cwd: "/p", repos: { list: [main], projectKey: "/p" } });
  await settle();
  expect(attr("data-repo")).toBe("");
  expect(getRepoChoice("/p")).toBe("libs/lib");
  expect(localStorage.getItem(KEY)).toBe(before);
});

it("repoProjectKey waits for the worktree list and maps a linked worktree to its project", () => {
  const wt = { "/p": [{ path: "/p", branch: "main", main: true }, { path: "/wt", branch: "x", main: false }] };
  expect(repoProjectKey("/wt", {}, false)).toBeUndefined();
  expect(repoProjectKey(undefined, wt, true)).toBeUndefined();
  expect(repoProjectKey("/wt", wt, true)).toBe("/p");
  expect(repoProjectKey("/other", wt, true)).toBe("/other");
});
