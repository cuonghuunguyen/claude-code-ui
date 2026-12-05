// Pure parts of the Graph tab (git-graph-panel.svelte): constants, formatting, ref chip classes, the SVG paths of a lane cell. No UI framework.
import type { GraphRow } from "./git-graph.ts";
import { dateFormat } from "./i18n.ts";
import { timeAgo } from "./sessions.ts";

export const PAGE = 200;
export const LANE_W = 14;
export const ALL = "all";
export const HEAD = "HEAD";
export const short = (ref: string) => ref.replace(/^refs\/(heads|remotes|tags)\//, "");
export const DATETIME: Intl.DateTimeFormatOptions = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" };
export const when = (c: { time: number }) => (Date.now() / 1000 - c.time < 7 * 86400 ? timeAgo(c.time * 1000) : dateFormat().format(new Date(c.time * 1000)));
/** Same as the changes pane's diff style choice (no toggle here). */
export const storedStyle = (): "unified" | "split" => {
  try {
    return localStorage.getItem("claude-ui.diffStyle") === "unified" ? "unified" : "split";
  } catch {
    return "split";
  }
};

// Tinted chips (tokens in index.css, 4.5:1 text in both themes): local branch green, remote purple, HEAD yellow; tags keep the neutral border.
export const REF_LOCAL = "border-transparent bg-[color-mix(in_srgb,var(--ref-local)_18%,transparent)] text-ref-local";
export const REF_REMOTE = "border-transparent bg-[color-mix(in_srgb,var(--ref-remote)_18%,transparent)] text-ref-remote";
export const REF_HEAD = "border-transparent bg-[color-mix(in_srgb,var(--ref-head)_18%,transparent)] text-ref-head";

export const INPUT = "h-8 w-full rounded-md bg-secondary/60 pr-2 pl-2 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";

/** Commit list width after a drag, per browser; unset: the details pane keeps its default width. */
export const GRAPH_LIST_WIDTH_KEY = "claude-ui.graphListWidth";
export function loadListWidth(key: string): number | undefined {
  try {
    const n = Number(localStorage.getItem(key));
    return n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}
export function saveListWidth(w: number | undefined, key: string) {
  try {
    if (w) localStorage.setItem(key, String(w));
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked: the width lasts while the panel is open.
  }
}

/** The lanes of one row as SVG paths, one `d` per lane color (input lines from the top, parent lines to the bottom). `width`: the SVG width; `x`: the x of lane `i`. */
export function cellPaths(row: GraphRow, h: number) {
  const x = (i: number) => LANE_W / 2 + i * LANE_W;
  const mid = h / 2;
  const curve = (i: number, j: number) => `M ${x(i)} 0 C ${x(i)} ${mid}, ${x(j)} ${mid}, ${x(j)} ${h} `;
  const width = Math.max(row.input.length, row.output.length, row.col + 1) * LANE_W;
  const byColor: Record<number, string> = {};
  const add = (color: number, d: string) => void (byColor[color] = (byColor[color] ?? "") + d);
  // A lane waiting for this commit ends at its node; any other lane goes on, to its index in `output`.
  row.input.forEach((l, i) => add(l.color, row.through[i]! < 0 ? `M ${x(i)} 0 L ${x(row.col)} ${mid} ` : curve(i, row.through[i]!)));
  for (const j of row.edges) add(row.output[j]!.color, `M ${x(row.col)} ${mid} L ${x(j)} ${h} `);
  return { width, mid, cx: x(row.col), paths: Object.entries(byColor).map(([c, d]) => ({ color: Number(c), d })) };
}

/** The chips a commit shows: refs[0] === "HEAD" means attached (the branch after it is HEAD's); HEAD later in the list means detached. */
export function chipsOf(refs: string[]): { headChip: boolean; chips: { ref: string; cls: string; bold: boolean; tag: boolean }[] } {
  const head = refs[0] === "HEAD";
  const names = refs.filter((r) => r !== "HEAD");
  return {
    headChip: refs.includes("HEAD") && (!head || !names.length),
    chips: names.map((r, i) => ({ ref: r, cls: head && i === 0 ? REF_HEAD : r.startsWith("refs/heads/") ? REF_LOCAL : r.startsWith("refs/remotes/") ? REF_REMOTE : "", bold: head && i === 0, tag: r.startsWith("refs/tags/") })),
  };
}
