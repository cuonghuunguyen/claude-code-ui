// @module-tag regression
// @vitest-environment jsdom
import { parseDiffFromFile, VirtualizedFileDiff, Virtualizer } from "@pierre/diffs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canSetRowHeights, diffRows, heightFloor, holdHeightWhilePressed, jumpKeys, keepAtEnd, measureRowHeights, rowHeightWriter, SCROLL_QUIET_MS, wrapRows } from "./diff-row-heights.ts";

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
    // Wide characters take two columns and break anywhere.
    ["漢字漢字漢", 8, 2],
    ["ab 😀😀😀", 8, 2],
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

describe("diffRows: two hunks", () => {
  it("each hunk starts at its own index; unchanged lines between hunks have no row", () => {
    const old = Array.from({ length: 40 }, (_, k) => `l${k}`);
    const now = old.map((l, k) => (k === 2 ? "x" : k === 30 ? "y" : l));
    const diff = parseDiffFromFile({ name: "f.ts", contents: `${old.join("\n")}\n` }, { name: "f.ts", contents: `${now.join("\n")}\n` });
    expect(diff.hunks.length).toBe(2);
    for (const split of [false, true]) {
      const { rows } = diffRows(diff, split);
      const want = diff.hunks.flatMap((h) => Array.from({ length: split ? h.splitLineCount : h.unifiedLineCount }, (_, k) => (split ? h.splitLineStart : h.unifiedLineStart) + k));
      expect(rows.map((r) => r.index)).toEqual(want);
    }
  });
});

describe("rowHeightWriter", () => {
  const setup = ({ scrollTop = 1000, scrollHeight = 5000, split = false } = {}) => {
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => (f(0), 1));
    const cache = { heightDeltas: new Map<number, number>([[3, 20]]), measuredHeightDeltaTotal: 20 };
    const instance = { cache, invalidateDerivedLayoutCache: vi.fn(), virtualizer: { markDOMDirty: vi.fn(), computeRenderRangeAndEmit: vi.fn() } };
    const root = document.createElement("div");
    root.scrollTo = vi.fn() as never;
    let top = scrollTop;
    let height = scrollHeight;
    Object.defineProperty(root, "scrollTop", { get: () => top, set: (v: number) => (top = v) });
    Object.defineProperty(root, "clientHeight", { value: 500 });
    Object.defineProperty(root, "scrollHeight", { get: () => height });
    root.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
    const rendered = document.createElement("div");
    // Rows 9 (above the view), 10 (the top row of the view) and 11.
    // Split index differs: 4, 5, 6.
    rendered.innerHTML = `<div data-content><div data-line data-line-index="9,4"></div><div data-line data-line-index="10,5"></div><div data-line data-line-index="11,6"></div></div>`;
    const bottoms = [90, 110, 130];
    rendered.querySelectorAll("[data-line]").forEach((l, k) => (l.getBoundingClientRect = () => ({ bottom: bottoms[k] }) as DOMRect));
    // The library's render pass grows the box by what was written.
    instance.virtualizer.computeRenderRangeAndEmit.mockImplementation(() => (height = scrollHeight + cache.measuredHeightDeltaTotal - 20));
    return { cache, instance, root, writer: rowHeightWriter({ instance, root, rendered, split }) };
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

  it("split: the top row of the view is read by its split index", () => {
    const { root, writer } = setup({ split: true });
    writer.write(new Map([[4, 40]]));
    // Row 4 (split) is above row 5, the top row of the view.
    expect(root.scrollTo).toHaveBeenCalledWith({ top: 1040, behavior: "instant" });
  });

  it("a view at the end stays at the end when rows grow", () => {
    const { root, writer } = setup({ scrollTop: 4500 });
    writer.write(new Map([[50, 300]]));
    expect(root.scrollTo).toHaveBeenCalledWith({ top: 4800, behavior: "instant" });
  });

  it("waits while the box scrolls (a smooth End or a thumb drag is not cut short)", () => {
    vi.useFakeTimers();
    try {
      const { cache, root, writer } = setup();
      root.dispatchEvent(new Event("scroll"));
      writer.write(new Map([[5, 40]]));
      expect(cache.heightDeltas.has(5)).toBe(false);
      vi.advanceTimersByTime(SCROLL_QUIET_MS);
      expect(cache.heightDeltas.get(5)).toBe(40);
    } finally {
      vi.useRealTimers();
    }
  });
  it("waits while a button is held in the box (a thumb held still sends no scroll event) and after its release", () => {
    vi.useFakeTimers();
    try {
      const { cache, root, writer } = setup();
      root.dispatchEvent(new Event("pointerdown"));
      writer.write(new Map([[5, 40]]));
      vi.advanceTimersByTime(SCROLL_QUIET_MS * 10);
      expect(cache.heightDeltas.has(5)).toBe(false);
      window.dispatchEvent(new Event("pointerup"));
      vi.advanceTimersByTime(SCROLL_QUIET_MS - 1);
      expect(cache.heightDeltas.has(5)).toBe(false);
      vi.advanceTimersByTime(SCROLL_QUIET_MS);
      expect(cache.heightDeltas.get(5)).toBe(40);
      writer.cancel();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("measureRowHeights", () => {
  // jsdom has no layout: a cell is as tall as its text wraps at 10 px per character in its own width; the ruler is 10 px per character.
  const fakeLayout = () => {
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const len = this.textContent?.length ?? 0;
      if (this.tagName === "SPAN") return { width: len * 10, height: 20 } as DOMRect;
      const width = parseFloat(this.style.width) || 0;
      return { width, height: Math.max(1, Math.ceil((len * 10) / width)) * 20 } as DOMRect;
    };
    return () => (HTMLElement.prototype.getBoundingClientRect = rect);
  };
  const g = (width: number) => ({ css: "font-family:monospace", width, textWidth: width });

  it("split: each side is laid out at its own column's width, the row as tall as its taller side", () => {
    const restore = fakeLayout();
    try {
      const slices: Map<number, number>[] = [];
      // Deletion column 100 px (10 characters), addition column 150 px (15 characters).
      measureRowHeights({
        rows: [
          { index: 0, del: "a".repeat(12), add: "b".repeat(12) },
          { index: 1, add: "b".repeat(15) },
          { index: 2, del: "a".repeat(15), add: "x" },
        ],
        geometry: g(100),
        addGeometry: g(150),
        lineHeight: 20,
        onSlice: (d) => slices.push(new Map(d)),
      });
      // The estimate, then the layout (synchronous first slice: three rows fit in one).
      expect(slices.length).toBe(2);
      expect(Object.fromEntries(slices[1]!)).toEqual({ 0: 20, 1: 0, 2: 20 });
      expect(Object.fromEntries(slices[0]!)).toEqual({ 0: 20, 1: 0, 2: 20 });
    } finally {
      restore();
    }
  });

  it("lays out from both ends toward the middle, a slice per task, and stops on cancel", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // Each clock read 0.6 ms later, a 1 ms budget: one chunk of two rows per slice.
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 0.6));
    const restore = fakeLayout();
    try {
      const rows = Array.from({ length: 10 }, (_, index) => ({ index, add: "y".repeat(index + 1) }));
      const order: number[][] = [];
      const cancel = measureRowHeights({ rows, geometry: g(50), lineHeight: 20, chunk: 2, budget: 1, onSlice: (d) => order.push([...d.keys()]) });
      // Estimate of all rows, then the last two rows at once.
      expect(order.map((o) => o.sort((a, b) => a - b))).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [8, 9]]);
      vi.advanceTimersToNextTimer();
      expect(order[2]!.sort()).toEqual([0, 1]);
      vi.advanceTimersToNextTimer();
      expect(order[3]!.sort()).toEqual([6, 7]);
      cancel();
      vi.runAllTimers();
      expect(order.length).toBe(4);
      expect(document.body.childElementCount).toBe(0);
    } finally {
      restore();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });
});

describe("holdHeightWhilePressed", () => {
  it("the diff keeps its height while a button is held in the box (a thumb drag is not dropped), and is let go on release", () => {
    const root = document.createElement("div");
    const el = document.createElement("div");
    root.append(el);
    document.body.append(root);
    el.getBoundingClientRect = () => ({ height: 5000 }) as DOMRect;
    const release = vi.fn();
    const hold = holdHeightWhilePressed(root, el, release);
    root.dispatchEvent(new Event("pointerdown"));
    expect(hold.held()).toBe(true);
    expect([el.style.height, el.style.maxHeight, el.style.minHeight, el.style.overflow]).toEqual(["5000px", "5000px", "5000px", "clip"]);
    window.dispatchEvent(new Event("pointerup"));
    expect(hold.held()).toBe(false);
    expect([el.style.height, el.style.maxHeight, el.style.overflow]).toEqual(["", "", ""]);
    expect(release).toHaveBeenCalledTimes(1);
    hold.cancel();
    root.dispatchEvent(new Event("pointerdown"));
    expect(hold.held()).toBe(false);
  });
});

describe("heightFloor", () => {
  it("the diff element is never shorter than the library's height plus its code block's padding", () => {
    const host = document.createElement("div");
    const pre = document.createElement("pre");
    pre.style.paddingTop = "8px";
    pre.style.paddingBottom = "8px";
    host.attachShadow({ mode: "open" }).append(pre);
    heightFloor(host, { height: 1000 });
    expect(host.style.minHeight).toBe("1016px");
    heightFloor(host, { height: 0 });
    heightFloor(host, undefined);
    expect(host.style.minHeight).toBe("1016px");
  });
});

describe("keepAtEnd", () => {
  const setup = (top: number) => {
    let observed: ResizeObserverCallback = () => {};
    vi.stubGlobal("ResizeObserver", class { constructor(cb: ResizeObserverCallback) { observed = cb; } observe() {} disconnect() {} });
    const root = document.createElement("div");
    let st = top;
    let sh = 5000;
    Object.defineProperty(root, "scrollTop", { get: () => st, set: (v: number) => (st = v) });
    Object.defineProperty(root, "clientHeight", { value: 500 });
    Object.defineProperty(root, "scrollHeight", { get: () => sh });
    root.scrollTo = vi.fn(({ top }: { top: number }) => (st = top)) as never;
    keepAtEnd(root, document.createElement("div"));
    const grow = (by: number) => ((sh += by), observed([], {} as ResizeObserver));
    return { root, grow, scroll: (to: number) => ((st = to), root.dispatchEvent(new Event("scroll"))) };
  };
  it("a view at the end follows the content when it grows", () => {
    const { root, grow, scroll } = setup(0);
    scroll(4500);
    grow(300);
    expect(root.scrollTo).toHaveBeenCalledWith({ top: 4800, behavior: "instant" });
  });
  it("a view elsewhere is left alone: at first, and after scrolling away from the end", () => {
    const { root, grow, scroll } = setup(0);
    grow(300);
    scroll(4800);
    scroll(4000);
    grow(300);
    expect(root.scrollTo).not.toHaveBeenCalled();
  });
});

describe("jumpKeys", () => {
  const setup = () => {
    const root = document.createElement("div");
    root.innerHTML = `<div class="row"></div><input />`;
    document.body.append(root);
    Object.defineProperty(root, "clientHeight", { value: 500 });
    Object.defineProperty(root, "scrollHeight", { value: 5000 });
    root.scrollTo = vi.fn() as never;
    jumpKeys(root);
    const press = (target: Element, key: string, mods: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return { root, press, row: root.querySelector(".row")!, input: root.querySelector("input")! };
  };
  it("End and Home in the box jump at once to the end and the start", () => {
    const { root, press, row } = setup();
    expect(press(row, "End")).toBe(true);
    expect(root.scrollTo).toHaveBeenLastCalledWith({ top: 4500, behavior: "instant" });
    expect(press(root, "Home")).toBe(true);
    expect(root.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" });
    press(row, "ArrowDown", { metaKey: true });
    expect(root.scrollTo).toHaveBeenLastCalledWith({ top: 4500, behavior: "instant" });
    press(row, "Home", { ctrlKey: true });
    expect(root.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" });
  });
  it("leaves other keys, Shift+End (selection) and text fields to the browser", () => {
    const { root, press, row, input } = setup();
    expect(press(row, "PageDown")).toBe(false);
    expect(press(row, "End", { shiftKey: true })).toBe(false);
    expect(press(input, "End")).toBe(false);
    expect(press(row, "ArrowDown")).toBe(false);
    expect(root.scrollTo).not.toHaveBeenCalled();
  });
});
