// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { addTag, formatTag, tagLabel, type FilterTag } from "./session-filters.ts";
import { setLocalePref } from "./i18n.ts";
import { activeFilterToken, filterDesc, filterNames, filterValues, valueContext } from "./session-suggest.ts";
import { parseSessionQuery } from "./sessions.ts";

describe("activeFilterToken", () => {
  it("finds an @ at the start or after whitespace, naming the filter being typed", () => {
    expect(activeFilterToken("@", 1)).toEqual({ start: 0, stage: "name", query: "" });
    expect(activeFilterToken("login @pro", 10)).toEqual({ start: 6, stage: "name", query: "pro" });
  });
  it("opens nothing for an @ inside a word", () => {
    expect(activeFilterToken("a@b", 3)).toBeUndefined();
    expect(activeFilterToken("mail me a@", 10)).toBeUndefined();
  });
  it("reads the value of a known filter, quoted or not; an unknown key opens nothing", () => {
    expect(activeFilterToken("@project=sh", 11)).toEqual({ start: 0, stage: "value", key: "project", query: "sh" });
    expect(activeFilterToken('x @project="my a', 16)).toEqual({ start: 2, stage: "value", key: "project", query: "my a" });
    expect(activeFilterToken("@foo=x", 6)).toBeUndefined();
  });
  it("stops at the caret", () => {
    expect(activeFilterToken("@pro rest", 4)).toEqual({ start: 0, stage: "name", query: "pro" });
    expect(activeFilterToken("@project=a b", 12)).toBeUndefined();
  });
});

describe("filterNames", () => {
  it("lists every filter for a bare @, prefix matches before substring matches", () => {
    expect(filterNames("")).toEqual(["project", "side", "branch", "engine", "status"]);
    expect(filterNames("s")).toEqual(["side", "status"]);
    expect(filterNames("ch")).toEqual(["branch"]);
    expect(filterNames("n")).toEqual(["branch", "engine"]);
    expect(filterNames("zz")).toEqual([]);
  });
});

describe("filterValues", () => {
  const ctx = valueContext({
    projects: ["/home/u/shop", "/home/u/api", "/srv/shop"],
    worktrees: { "/home/u/shop": [{ branch: "main" }, { branch: "feat/cart" }, { branch: undefined }] },
    sideName: (cwd) => (cwd.startsWith("/srv") ? "SSH: box" : "This machine"),
    sideId: (cwd) => (cwd.startsWith("/srv") ? "ssh:box" : "local"),
    sideOrder: ["local", "ssh:box"],
  });
  const labels = (key: Parameters<typeof filterValues>[0], q: string, tags: FilterTag[] = []) => filterValues(key, q, ctx, tags).map((v) => v.label);

  it("project: distinct names, sorted; typing narrows, prefix first", () => {
    expect(labels("project", "")).toEqual(["api", "shop"]);
    expect(labels("project", "ho")).toEqual(["shop"]);
    expect(labels("project", "P")).toEqual(["api", "shop"]);
  });
  it("side: this machine first", () => {
    expect(labels("side", "")).toEqual(["This machine", "SSH: box"]);
  });
  it("branch: the branches of the worktrees, without a detached one", () => {
    expect(labels("branch", "")).toEqual(["feat/cart", "main"]);
  });
  it("engine and status: fixed lists with display labels and ids as values", () => {
    expect(filterValues("engine", "", ctx, [])).toEqual([{ value: "claude", label: "Claude" }, { value: "opencode", label: "OpenCode" }]);
    expect(filterValues("status", "att", ctx, [])).toEqual([{ value: "attention", label: "needs attention" }]);
  });
  it("engine: Codex only when an engines row or a listed session names it", () => {
    expect(filterValues("engine", "", { ...ctx, engines: ["claude", "codex"] }, []).map((v) => v.label)).toEqual(["Claude", "OpenCode", "Codex"]);
  });
  it("the hint of @engine names the offered engines, in the language of the app", async () => {
    expect(filterDesc("engine")).toBe("Claude or OpenCode");
    expect(filterDesc("engine", ["claude", "codex"])).toBe("Claude, OpenCode, or Codex");
    await setLocalePref("vi");
    expect(filterDesc("engine", ["codex"])).toBe("Claude, OpenCode hoặc Codex");
    await setLocalePref("system");
  });
  it("hides a value already tagged", () => {
    expect(labels("engine", "", [{ key: "engine", value: "claude" }])).toEqual(["OpenCode"]);
  });
});

describe("addTag", () => {
  it("drops a duplicate, case-insensitively", () => {
    const tags: FilterTag[] = [{ key: "project", value: "Shop" }];
    expect(addTag(tags, { key: "project", value: "shop" })).toBe(tags);
    expect(addTag(tags, { key: "project", value: "api" })).toHaveLength(2);
  });
  it("archived and running/attention exclude each other", () => {
    const live: FilterTag[] = [{ key: "status", value: "running" }, { key: "engine", value: "claude" }];
    expect(addTag(live, { key: "status", value: "archived" })).toEqual([{ key: "engine", value: "claude" }, { key: "status", value: "archived" }]);
    expect(addTag([{ key: "status", value: "archived" }], { key: "status", value: "attention" })).toEqual([{ key: "status", value: "attention" }]);
  });
});

describe("tags as text", () => {
  it("formatTag quotes a value with spaces and parseSessionQuery reads it back", () => {
    const tag: FilterTag = { key: "project", value: "my app" };
    expect(formatTag(tag)).toBe('@project="my app"');
    expect(parseSessionQuery(`${formatTag(tag)} x`)).toEqual({ tags: [tag], text: "x" });
  });
  it("tagLabel shows the key and the display value", () => {
    expect(tagLabel({ key: "project", value: "shop" })).toBe("project: shop");
    expect(tagLabel({ key: "engine", value: "opencode" })).toBe("engine: OpenCode");
    expect(tagLabel({ key: "status", value: "attention" })).toBe("status: needs attention");
  });
});
