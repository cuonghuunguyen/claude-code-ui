// @module-tag regression
// @vitest-environment jsdom
import { parseDiffFromFile, VirtualizedFileDiff, Virtualizer } from "@pierre/diffs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canSetRowHeights, diffRows, rowHeightWriter, wrapRows } from "./diff-row-heights.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

// A loaded large diff with wrapped lines: End and a scrollbar drag stopped short because the library knew a row's height only once drawn.
// The heights are written into the library's private height cache; a library update that moves it must fail here, not silently in the app.
it("the library keeps its row heights where the writer puts them", { tags: ["contract"] }, () => {
  expect(canSetRowHeights(new VirtualizedFileDiff({ overflow: "wrap" }, new Virtualizer(), { lineHeight: 20 } as never))).toBe(true);
});

describe("wrapRows: the instant estimate wraps as the diff does", () => {
  it.each([
    ["", 10, 1],
    ["short", 10, 1],
    ["exactly 10", 10, 1],
    // At the space: "lorem " / "ipsum"
    ["lorem ipsum", 8, 2],
    // Spaces at the end of a row hang: they do not start a row.
    ["abcdefgh        x", 8, 2],
    // A word longer than a row is cut.
    ["abcdefghijklmnopqrst", 8, 3],
    ["ab abcdefghijklmnop", 8, 3],
    // A tab goes to the next stop.
    ["\t\t\tabcd", 8, 2],
  ])("%j at %i columns: %i rows", (s, cols, rows) => {
    expect(wrapRows(s, cols, 2)).toBe(rows);
  });
});

describe("diffRows: the library's row order", () => {
  const diff = parseDiffFromFile({ name: "f.ts", contents: "a\nb\nc\nd\n" }, { name: "f.ts", contents: "a\nB\nB2\nc\nd\n" });
  it("unified: context, removed lines, then added lines, one index per row", () => {
    const { rows } = diffRows(diff, false);
    const hunk = diff.hunks[0]!;
    expect(rows.map((r) => r.index)).toEqual(Array.from({ length: hunk.unifiedLineCount }, (_, k) => hunk.unifiedLineStart + k));
    expect(rows.map((r) => r.del ?? r.add)).toEqual(["a", "b", "B", "B2", "c", "d"]);
  });
  it("split: a removed and an added line share a row", () => {
    const { rows, byAdd, byDel } = diffRows(diff, true);
    expect(rows.map((r) => [r.del, r.add])).toEqual([
      ["a", "a"],
      ["b", "B"],
      [undefined, "B2"],
      ["c", "c"],
      ["d", "d"],
    ]);
    expect(byAdd.get(2)).toBe(rows[2]!.index);
    expect(byDel.get(1)).toBe(rows[1]!.index);
  });
});

describe("rowHeightWriter", () => {
  const setup = () => {
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => (f(0), 1));
    const cache = { heightDeltas: new Map<number, number>([[3, 20]]), measuredHeightDeltaTotal: 20 };
    const instance = { cache, invalidateDerivedLayoutCache: vi.fn(), virtualizer: { markDOMDirty: vi.fn(), computeRenderRangeAndEmit: vi.fn() } };
    const root = document.createElement("div");
    root.scrollTo = vi.fn() as never;
    Object.defineProperty(root, "scrollTop", { value: 1000 });
    root.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
    const rendered = document.createElement("div");
    // Rows 9 (above the view), 10 (the top row of the view) and 11.
    rendered.innerHTML = `<div data-content><div data-line data-line-index="9,9"></div><div data-line data-line-index="10,10"></div><div data-line data-line-index="11,11"></div></div>`;
    const bottoms = [90, 110, 130];
    rendered.querySelectorAll("[data-line]").forEach((l, k) => (l.getBoundingClientRect = () => ({ bottom: bottoms[k] }) as DOMRect));
    return { cache, instance, root, writer: rowHeightWriter({ instance, root, rendered, split: false }) };
  };

  it("writes the heights and keeps the top row of the view in place when rows above it grow", () => {
    const { cache, instance, root, writer } = setup();
    writer.write(
      new Map([
        [3, 60],
        [5, 40],
        [10, 20],
        [50, 100],
      ]),
    );
    expect(Object.fromEntries(cache.heightDeltas)).toEqual({ 3: 60, 5: 40, 10: 20, 50: 100 });
    expect(cache.measuredHeightDeltaTotal).toBe(220);
    expect(instance.virtualizer.computeRenderRangeAndEmit).toHaveBeenCalled();
    // Rows 3 and 5 are above row 10: +40 and +40.
    expect(root.scrollTo).toHaveBeenCalledWith({ top: 1080, behavior: "instant" });
  });

  it("does not move the view when only rows below its top change, nor lay out again when nothing changed", () => {
    const { instance, root, writer } = setup();
    writer.write(new Map([[3, 20]]));
    expect(instance.virtualizer.computeRenderRangeAndEmit).not.toHaveBeenCalled();
    writer.write(new Map([[12, 40]]));
    expect(instance.virtualizer.computeRenderRangeAndEmit).toHaveBeenCalledTimes(1);
    expect(root.scrollTo).not.toHaveBeenCalled();
  });
});
