import type { FileDiffMetadata } from "@pierre/diffs";

/**
 * Exact row heights for a virtualized diff with wrapped lines (diffs-pierre-virtual-diff.svelte).
 *
 * The library's virtualizer gives every row it has not drawn the height of one line and corrects it only when the row is drawn.
 * A wrapped line is taller, so the scroll range was too short: End or a scrollbar drag to the bottom stopped short while the range grew.
 * Here every row of the diff is laid out once, off screen, with the style and width of a drawn row (a few milliseconds per slice, between
 * frames), and its height goes into the library's height cache, as if the library had drawn it. The range is then the real one before
 * the user scrolls; the library still measures each row it draws.
 */

/** One row of the diff in the library's own order: `index` is the library's line index (unified or split), the text of each side it shows. */
export interface DiffRow {
  index: number;
  del?: string;
  add?: string;
}

export interface DiffRows {
  rows: DiffRow[];
  /** Row index of an addition / deletion line index (a line annotation's place). */
  byAdd: Map<number, number>;
  byDel: Map<number, number>;
}

const text = (s: string | undefined) => s?.replace(/\r?\n$/, "");

/** The rows inside the hunks (always drawn). Unchanged lines between hunks are folded unless expanded: they keep the library's estimate. */
export function diffRows(diff: FileDiffMetadata, split: boolean): DiffRows {
  const rows: DiffRow[] = [];
  const byAdd = new Map<number, number>();
  const byDel = new Map<number, number>();
  const push = (index: number, del: number | undefined, add: number | undefined) => {
    rows.push({ index, del: del === undefined ? undefined : text(diff.deletionLines[del]), add: add === undefined ? undefined : text(diff.additionLines[add]) });
    if (del !== undefined) byDel.set(del, index);
    if (add !== undefined) byAdd.set(add, index);
  };
  for (const hunk of diff.hunks) {
    let row = split ? hunk.splitLineStart : hunk.unifiedLineStart;
    for (const c of hunk.hunkContent) {
      if (c.type === "context") {
        // Unified: one row with the line; split: the line on both sides.
        for (let k = 0; k < c.lines; k++) push(row + k, split ? c.deletionLineIndex + k : undefined, c.additionLineIndex + k);
        row += c.lines;
      } else if (split) {
        const n = Math.max(c.deletions, c.additions);
        for (let k = 0; k < n; k++) push(row + k, k < c.deletions ? c.deletionLineIndex + k : undefined, k < c.additions ? c.additionLineIndex + k : undefined);
        row += n;
      } else {
        // Unified: the removed lines, then the added ones.
        for (let k = 0; k < c.deletions; k++) push(row + k, c.deletionLineIndex + k, undefined);
        for (let k = 0; k < c.additions; k++) push(row + c.deletions + k, undefined, c.additionLineIndex + k);
        row += c.deletions + c.additions;
      }
    }
  }
  return { rows, byAdd, byDel };
}

// What decides where a line wraps and how tall it is.
const LAYOUT_PROPS = [
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "font-variant",
  "font-feature-settings",
  "font-variation-settings",
  "font-kerning",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "tab-size",
  "white-space",
  "word-break",
  "overflow-wrap",
  "line-break",
  "hyphens",
  "text-transform",
  "text-indent",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "box-sizing",
];

/** The style and width of a drawn row: rows are laid out alike while it is unchanged. */
export interface RowGeometry {
  key: string;
  css: string;
  width: number;
  /** Width less the inline padding. */
  textWidth: number;
}

export function rowGeometry(line: Element): RowGeometry {
  const cs = getComputedStyle(line);
  const css = LAYOUT_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";");
  const width = line.getBoundingClientRect().width;
  const textWidth = width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  return { key: `${width}|${css}`, css, width, textWidth };
}

export interface MeasureOptions {
  rows: DiffRow[];
  /** Style and width of a drawn row (rowGeometry): unified rows, and the deletion side of split rows. */
  geometry: Omit<RowGeometry, "key">;
  /** Split: style and width of a drawn addition row. Its column may be wider than the deletion column (a border): default `geometry`. */
  addGeometry?: Omit<RowGeometry, "key">;
  /** Height the library gives a row it has not measured. */
  lineHeight: number;
  /** Extra height under a row (a line annotation), measured once per row. */
  extra?: (index: number, probe: HTMLElement) => number;
  /** Heights of a slice of rows (row index -> height minus lineHeight). */
  onSlice: (deltas: Map<number, number>) => void;
  /** Time per slice, ms. */
  budget?: number;
  /** Rows laid out per layout pass. */
  chunk?: number;
}

// East Asian wide characters and emoji (a surrogate pair): two columns, and a row may break before and after each.
const wide = (c: number) =>
  (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xd800 && c <= 0xdbff) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6);

/**
 * Visual rows of a line wrapped at `cols` columns as the diff wraps it (`white-space: pre-wrap; word-break: break-word`): at spaces and
 * tabs (a tab to the next stop of `tab`) and around wide characters (two columns), spaces at the end of a row hang, a word longer than a
 * row is cut. Other break points of the browser (after a hyphen, around some punctuation) are not known here: the exact height comes from
 * the layout.
 */
export function wrapRows(s: string | undefined, cols: number, tab: number): number {
  if (!s) return 1;
  const w = Math.max(1, cols);
  let rows = 1;
  let col = 0;
  const place = (len: number) => {
    if (col > 0 && col + len > w) {
      rows++;
      col = 0;
    }
    while (col + len > w) {
      len -= w - col;
      rows++;
      col = 0;
    }
    col += len;
  };
  for (let i = 0; i < s.length; ) {
    const c = s.charCodeAt(i);
    if (c === 32 || c === 9) {
      col += c === 9 ? tab - (col % tab) : 1;
      i++;
      continue;
    }
    if (wide(c)) {
      place(2);
      i += c >= 0xd800 && c <= 0xdbff ? 2 : 1;
      continue;
    }
    let j = i + 1;
    while (j < s.length && s.charCodeAt(j) !== 32 && s.charCodeAt(j) !== 9 && !wide(s.charCodeAt(j))) j++;
    place(j - i);
    i = j;
  }
  return rows;
}

/**
 * Gives every row a height at once from its length (characters per row from the drawn row's font and width), then lays out every row off
 * screen, a slice per task, from both ends toward the middle (the end of the diff is where End and a scrollbar drag go), and gives the exact
 * heights. Each side of a split row is laid out at its own column's width. The first estimate puts End and a scrollbar drag near the end
 * before the exact heights are in; a later change above the view keeps the view on its line (the library anchors it). Returns the cancel.
 */
export function measureRowHeights({ rows, geometry, addGeometry = geometry, lineHeight, extra, onSlice, budget = 8, chunk = 200 }: MeasureOptions): () => void {
  const doc = document;
  const probe = doc.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.inert = true;
  probe.style.cssText = `position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:layout style paint;width:${Math.max(geometry.width, addGeometry.width)}px`;
  doc.body.append(probe);
  // One side: its layout cells and, for the estimate, its characters per row (a run of 100 characters in the row's font, and the row's
  // width less its padding).
  const side = (g: Omit<RowGeometry, "key">) => {
    const cells: HTMLDivElement[] = [];
    for (let k = 0; k < chunk; k++) {
      const d = doc.createElement("div");
      d.style.cssText = `${g.css};display:block;width:${g.width}px;margin:0;border:0`;
      cells.push(d);
    }
    const ruler = doc.createElement("span");
    ruler.style.cssText = `${g.css};display:inline;padding:0;white-space:pre`;
    ruler.textContent = "0".repeat(100);
    probe.append(ruler);
    const charWidth = ruler.getBoundingClientRect().width / 100;
    const cols = charWidth > 0 ? Math.floor((g.textWidth + 0.01) / charWidth) : 0;
    const tab = parseInt(getComputedStyle(ruler).tabSize, 10) || 2;
    ruler.remove();
    return { cells, cols, tab };
  };
  const del = side(geometry);
  const add = addGeometry === geometry ? del : side(addGeometry);
  if (del.cols > 0 && add.cols > 0) {
    const first = new Map<number, number>();
    for (const r of rows) first.set(r.index, (Math.max(wrapRows(r.del, del.cols, del.tab), r.add === undefined ? 1 : wrapRows(r.add, add.cols, add.tab)) - 1) * lineHeight);
    onSlice(first);
  }
  let lo = 0;
  let hi = rows.length;
  let fromEnd = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // An empty line is one line high, like the library's.
  const fill = (cell: HTMLDivElement, s: string | undefined) => {
    cell.textContent = s ? s : " ";
    return cell;
  };
  const layout = (from: number, to: number, out: Map<number, number>) => {
    const used: [DiffRow, HTMLDivElement | undefined, HTMLDivElement | undefined][] = [];
    const placed: HTMLDivElement[] = [];
    // Unified: one pool (del === add); a row has one side, so `from..to` (at most `chunk` rows) needs at most `chunk` cells.
    let d = 0;
    let a = 0;
    for (let i = from; i < to; i++) {
      const r = rows[i]!;
      const delCell = r.del !== undefined || r.add === undefined ? fill(del.cells[d++]!, r.del) : undefined;
      const addCell = r.add !== undefined ? fill((add === del ? del.cells[d++] : add.cells[a++])!, r.add) : undefined;
      if (delCell) placed.push(delCell);
      if (addCell) placed.push(addCell);
      used.push([r, delCell, addCell]);
    }
    probe.replaceChildren(...placed);
    for (const [r, x, y] of used) {
      // Split: the row is as tall as its taller side.
      const h = Math.max(x?.getBoundingClientRect().height ?? 0, y?.getBoundingClientRect().height ?? 0, lineHeight);
      out.set(r.index, h + (extra?.(r.index, probe) ?? 0) - lineHeight);
    }
  };
  const step = () => {
    timer = undefined;
    const t0 = performance.now();
    const out = new Map<number, number>();
    while (lo < hi && performance.now() - t0 < budget) {
      if (fromEnd) {
        const from = Math.max(lo, hi - chunk);
        layout(from, hi, out);
        hi = from;
      } else {
        const to = Math.min(hi, lo + chunk);
        layout(lo, to, out);
        lo = to;
      }
      fromEnd = !fromEnd;
    }
    probe.replaceChildren();
    if (out.size) onSlice(out);
    if (lo < hi) timer = setTimeout(step, 0);
    else probe.remove();
  };
  // The first slice at once: the rows at both ends are exact before a key or a drag can reach them.
  step();
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    probe.remove();
  };
}

/** The parts of the library's VirtualizedFileDiff (@pierre/diffs 1.5, private) that hold the measured row heights. */
interface HeightCache {
  cache: { heightDeltas: Map<number, number>; measuredHeightDeltaTotal: number };
  invalidateDerivedLayoutCache(includeEstimatedHeights: boolean, resetRenderRange?: boolean): void;
  virtualizer: { markDOMDirty(): void; computeRenderRangeAndEmit: () => void };
}

function heightCache(instance: unknown): HeightCache | undefined {
  const i = instance as Partial<HeightCache> | undefined;
  return i?.cache?.heightDeltas instanceof Map && typeof i.cache.measuredHeightDeltaTotal === "number" && typeof i.invalidateDerivedLayoutCache === "function" && typeof i.virtualizer?.markDOMDirty === "function" && typeof i.virtualizer.computeRenderRangeAndEmit === "function"
    ? (i as HeightCache)
    : undefined;
}

/** Whether this library version keeps its row heights where rowHeightWriter writes them. */
export const canSetRowHeights = (instance: unknown) => heightCache(instance) !== undefined;

export interface RowHeightWriterOptions {
  /** The library's VirtualizedFileDiff. */
  instance: unknown;
  /** The element that scrolls the diff. */
  root: HTMLElement;
  /** The diff's drawn rows (the shadow root of its container). */
  rendered: ParentNode;
  split: boolean;
}

/** Quiet time after the last scroll event (or the release of a button held in the box) before heights are written: a write never cuts a smooth scroll (End, Home) or a thumb drag short. */
export const SCROLL_QUIET_MS = 150;

/**
 * Writes measured row heights (row index -> height minus one line) into the library's height cache, as its own measuring does, and lays the
 * diff out again; once per frame, and only when the box has not scrolled for SCROLL_QUIET_MS (the rows then drawn are those of the view).
 * A view at the end stays at the end. Elsewhere the row at the top of the view stays in place: the scroll position moves by the height the
 * rows above it gained. (The library keeps a drawn line in place, but only while it is still drawn after the change: a large change above
 * the view would move the view to other lines.) A library without that cache is left alone: it keeps its own estimate.
 */
export function rowHeightWriter({ instance, root, rendered, split }: RowHeightWriterOptions): { write(deltas: Map<number, number>, after?: () => void): void; cancel(): void } {
  const i = heightCache(instance);
  let afterFlush: (() => void) | undefined;
  const queued = new Map<number, number>();
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let scheduled = false;
  let lastScroll = -Infinity;
  // The scroll position this writer set: its own scroll event is not the user's.
  let own = -1;
  const onScroll = () => {
    if (root.scrollTop !== own) lastScroll = performance.now();
    own = -1;
  };
  root.addEventListener("scroll", onScroll, { passive: true });
  // A button held down in the box (a thumb held still before or between moves sends no scroll event): a write would change the range and
  // the browser would drop the drag. Released on the button's release anywhere, then the quiet wait starts again.
  let held = false;
  const onDown = () => {
    held = true;
  };
  const onUp = () => {
    if (!held) return;
    held = false;
    lastScroll = performance.now();
  };
  // A release the window did not see (outside the page): the next move without a button.
  const onMove = (e: PointerEvent) => {
    if (e.buttons === 0) onUp();
  };
  root.addEventListener("pointerdown", onDown, { passive: true });
  window.addEventListener("pointerup", onUp, { passive: true });
  window.addEventListener("pointercancel", onUp, { passive: true });
  window.addEventListener("pointermove", onMove, { passive: true });
  // The first row whose bottom is in the view.
  const topRow = () => {
    const top = root.getBoundingClientRect().top;
    let best: number | undefined;
    for (const line of rendered.querySelectorAll("[data-content] > [data-line][data-line-index]")) {
      if (line.getBoundingClientRect().bottom <= top + 0.5) continue;
      const [u, s] = (line.getAttribute("data-line-index") ?? "").split(",");
      const index = Number(split ? s : u);
      if (Number.isFinite(index) && (best === undefined || index < best)) best = index;
    }
    return best;
  };
  const schedule = () => {
    timer = undefined;
    frame = requestAnimationFrame(flush);
  };
  const flush = () => {
    if (!i) return;
    const quiet = performance.now() - lastScroll;
    if (held) {
      timer = setTimeout(schedule, SCROLL_QUIET_MS);
      return;
    }
    if (quiet < SCROLL_QUIET_MS) {
      timer = setTimeout(schedule, SCROLL_QUIET_MS - quiet);
      return;
    }
    scheduled = false;
    const anchor = topRow();
    const before = root.scrollTop;
    const atEnd = before + root.clientHeight >= root.scrollHeight - 2;
    const { cache } = i;
    let changed = false;
    let above = 0;
    for (const [index, delta] of queued) {
      const prev = cache.heightDeltas.get(index) ?? 0;
      if (prev === delta) continue;
      changed = true;
      cache.measuredHeightDeltaTotal += delta - prev;
      if (anchor !== undefined && index < anchor) above += delta - prev;
      if (delta === 0) cache.heightDeltas.delete(index);
      else cache.heightDeltas.set(index, delta);
    }
    queued.clear();
    if (!changed) return;
    i.invalidateDerivedLayoutCache(false, false);
    // A render pass as after a resize: it reads the scroll position again. (The library's instanceChanged() would draw the window of the
    // last scroll position it read, which may be long gone.) It sets the new height, so the scroll position below is not cut to the old one.
    i.virtualizer.markDOMDirty();
    i.virtualizer.computeRenderRangeAndEmit();
    afterFlush?.();
    const top = atEnd ? root.scrollHeight - root.clientHeight : before + above;
    if (Math.abs(root.scrollTop - top) < 1) return;
    root.scrollTo({ top, behavior: "instant" });
    own = root.scrollTop;
    // Draw the rows of the new position now, not a frame later.
    i.virtualizer.markDOMDirty();
    i.virtualizer.computeRenderRangeAndEmit();
  };
  return {
    write(deltas, after) {
      afterFlush = after;
      for (const [index, delta] of deltas) queued.set(index, delta);
      if (scheduled) return;
      scheduled = true;
      frame = requestAnimationFrame(flush);
    },
    cancel() {
      if (scheduled) cancelAnimationFrame(frame);
      if (timer !== undefined) clearTimeout(timer);
      scheduled = false;
      queued.clear();
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointermove", onMove);
    },
  };
}

/**
 * While a button is held down in the scroll box, the diff element keeps its height: the library still corrects each row it draws whose
 * height is not yet laid out (in the first second after Load anyway), and a range that changes under a held scrollbar thumb makes the
 * browser drop the drag. The element is clipped at that height meanwhile; on release it is let go and `release` runs (the floor). A view at
 * the end then follows the diff (keepAtEnd). Returns the cleanup and whether a button is held.
 */
export function holdHeightWhilePressed(root: HTMLElement, el: HTMLElement, release: () => void): { held: () => boolean; cancel: () => void } {
  let held = false;
  const prev = { height: "", maxHeight: "", overflow: "" };
  const onDown = () => {
    if (held) return;
    held = true;
    const h = `${el.getBoundingClientRect().height}px`;
    prev.height = el.style.height;
    prev.maxHeight = el.style.maxHeight;
    prev.overflow = el.style.overflow;
    el.style.minHeight = h;
    el.style.height = h;
    el.style.maxHeight = h;
    el.style.overflow = "clip";
  };
  const onUp = () => {
    if (!held) return;
    held = false;
    el.style.height = prev.height;
    el.style.maxHeight = prev.maxHeight;
    el.style.overflow = prev.overflow;
    release();
  };
  const onMove = (e: PointerEvent) => {
    if (e.buttons === 0) onUp();
  };
  root.addEventListener("pointerdown", onDown, { passive: true });
  window.addEventListener("pointerup", onUp, { passive: true });
  window.addEventListener("pointercancel", onUp, { passive: true });
  window.addEventListener("pointermove", onMove, { passive: true });
  return {
    held: () => held,
    cancel: () => {
      onUp();
      root.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointermove", onMove);
    },
  };
}

/**
 * The library sometimes draws a pass of a fast scroll with buffers that add up to far less than the diff's height (a window of another
 * scroll position): its file element would shrink for a frame, the browser would cut the scroll position and the library's own scroll fix
 * would cancel the smooth scroll (End stopping short). The file element is never shorter than the diff: the height the library computed
 * (`instance.height`) plus the padding of its code block (outside the library's metrics).
 */
export function heightFloor(host: HTMLElement, instance: unknown): void {
  const h = (instance as { height?: unknown } | undefined)?.height;
  if (typeof h !== "number" || h <= 0) return;
  const pre = host.shadowRoot?.querySelector("pre");
  const cs = pre ? getComputedStyle(pre) : undefined;
  const pad = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
  host.style.minHeight = `${h + pad}px`;
}

/**
 * A view at the end stays at the end when the content grows (the library measures each row it draws; a drawn row may differ from the
 * height it was given). Read from scroll positions only, no input events. Returns the cleanup.
 */
export function keepAtEnd(root: HTMLElement, content: Element): () => void {
  const end = () => root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
  // Not at first: an empty box is at its end too, and the diff opens at its first line.
  let atEnd = false;
  const onScroll = () => {
    atEnd = root.scrollTop > 0 && end();
  };
  const ro = new ResizeObserver(() => {
    if (atEnd && !end()) root.scrollTo({ top: root.scrollHeight - root.clientHeight, behavior: "instant" });
  });
  root.addEventListener("scroll", onScroll, { passive: true });
  ro.observe(content);
  return () => {
    root.removeEventListener("scroll", onScroll);
    ro.disconnect();
  };
}

/**
 * End and Home (Cmd+Down and Cmd+Up on macOS, Ctrl+End and Ctrl+Home) on the focused diff box go to its end or start at once. The browser
 * would scroll there smoothly toward the end it saw at the key press while the library measures the rows it passes, so the end could
 * move during the scroll. Only keys whose target is the box or inside it, never in a text field. Returns the cleanup.
 */
export function jumpKeys(root: HTMLElement): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.shiftKey) return;
    const t = e.target as Element | null;
    if (t?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
    const end = (e.key === "End" && !e.metaKey) || (e.key === "ArrowDown" && e.metaKey && !e.ctrlKey);
    const start = (e.key === "Home" && !e.metaKey) || (e.key === "ArrowUp" && e.metaKey && !e.ctrlKey);
    if (!end && !start) return;
    e.preventDefault();
    root.scrollTo({ top: end ? root.scrollHeight - root.clientHeight : 0, behavior: "instant" });
  };
  root.addEventListener("keydown", onKey);
  return () => root.removeEventListener("keydown", onKey);
}
