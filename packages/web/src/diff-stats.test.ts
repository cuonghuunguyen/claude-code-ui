// @module-tag user-visible
import { parseDiffFromFile, processFile } from "@pierre/diffs";
import { createTwoFilesPatch } from "diff";
import { expect, it } from "vitest";
import { boundedPatch, lineStats, wholeFilePatch } from "./diff-stats.ts";

const pierre = (a: string, b: string) => {
  const { hunks } = parseDiffFromFile({ name: "f.ts", contents: a }, { name: "f.ts", contents: b });
  return { added: hunks.reduce((n, h) => n + h.additionLines, 0), removed: hunks.reduce((n, h) => n + h.deletionLines, 0) };
};

it.each([
  ["", "a\nb\n"],
  ["a\nb\n", ""],
  ["a\nb\nc\n", "a\nB\nc\n"],
  ["a\nb\nc", "a\nb\nc\n"],
  ["x\n", "x\n"],
  ["1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n", "1\n2\n3\n4\nfive\n6\n7\n8\n9\n10\n11\n"],
  ["+plus\n-minus\n", "-minus\n+plus\n"],
])("lineStats(%j, %j) equals the diffs library's counts", (a, b) => {
  expect(lineStats("f.ts", a, b)).toEqual(pierre(a, b));
});

const big = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag} ${i}\n`).join("");

it("lineStats gives up on a 20000-line rewrite in well under a second, and counts a file added or removed whole without a diff", { tags: ["regression"] }, () => {
  const t0 = performance.now();
  expect(lineStats("f.ts", big(20000, "old"), big(20000, "new"))).toBeUndefined();
  expect(performance.now() - t0).toBeLessThan(300);
  expect(lineStats("f.ts", "", big(20000, "n"))).toEqual({ added: 20000, removed: 0 });
  expect(lineStats("f.ts", big(5, "o"), "")).toEqual({ added: 0, removed: 5 });
  expect(lineStats("f.ts", "a\nb", "")).toEqual({ added: 0, removed: 2 });
  expect(lineStats("f.ts", "a\n", big(2500, "n"))).toBeUndefined();
});

it("boundedPatch is the library's patch for a rewrite it finishes, and parses as a whole-file replacement when it does not", { tags: ["regression"] }, () => {
  for (const [a, b] of [["a\nb\nc\n", "x\ny\n"], ["a\nb", "x\ny"], ["a\n", "x"], ["", "x\n"], ["a\nb\n", ""]] as const) {
    expect(boundedPatch("f.ts", "f.ts", a, b)).toBe(createTwoFilesPatch("f.ts", "f.ts", a, b));
    expect(wholeFilePatch("f.ts", "f.ts", a, b)).toBe(createTwoFilesPatch("f.ts", "f.ts", a, b));
  }
  const old = big(3000, "old");
  const next = big(2500, "new");
  const file = processFile(wholeFilePatch("f.ts", "f.ts", old, next), { oldFile: { name: "f.ts", contents: old }, newFile: { name: "f.ts", contents: next } });
  expect(file!.hunks.reduce((n, h) => [n[0] + h.additionLines, n[1] + h.deletionLines], [0, 0])).toEqual([2500, 3000]);
});

it("boundedPatch does not search a rewrite that shares no line: a 20000-line one is the whole file replaced at once", { tags: ["regression"] }, () => {
  const old = big(20000, "old");
  const next = big(20000, "new");
  const t0 = performance.now();
  const patch = boundedPatch("f.ts", "f.ts", old, next);
  expect(performance.now() - t0).toBeLessThan(200);
  expect(patch).toBe(wholeFilePatch("f.ts", "f.ts", old, next));
});
