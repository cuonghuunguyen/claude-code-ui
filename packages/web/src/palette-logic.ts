// Pure logic of the command palette (palette.tsx and the Svelte port share it).
import type { SearchHit, SessionSearchHits, SessionsSearchResult } from "@claude-ui/protocol";
import { t } from "./i18n.ts";
import { cleanSnippet } from "./pasted-text.ts";
import { grp, type PaletteItem } from "./palette-types.ts";

/** Rows per group, so a broad query over hundreds of sessions stays a short list (OpenCode asks the server for 50). The commands group is a finite catalog and is never cut: a command must not vanish when the catalog grows. */
const GROUP_LIMIT = 50;
const UNLIMITED_GROUP = "app.palette.groupCommands";

export const matchItems = (items: PaletteItem[], query: string) => {
  const q = query.trim().toLowerCase();
  const count: Record<string, number> = {};
  return items.filter(
    (i) => (q || !i.searchOnly) && `${i.title} ${i.description ?? ""}`.toLowerCase().includes(q) && (i.groupId === UNLIMITED_GROUP || (count[i.groupId] = (count[i.groupId] ?? 0) + 1) <= GROUP_LIMIT),
  );
};

/** On an option page the current value is the active row, so Enter keeps it. */
export const startRow = (items: PaletteItem[]) => Math.max(0, items.findIndex((i) => i.checked));

/** Folders are for @-mentions; the palette opens files (quick open does the same). */
export const fileItems = (paths: string[], open: (path: string) => void): PaletteItem[] =>
  paths
    .filter((p) => !p.endsWith("/"))
    .map((p) => ({ id: `file:${p}`, ...grp("app.palette.groupFiles"), title: p, path: p, run: () => open(p) }));

export const SEARCH_DEBOUNCE_MS = 250;

export type MessageSearch = { query: string; all: boolean; results: SessionSearchHits[]; done?: SessionsSearchResult; error?: string };

export type Messages = {
  /** The shown project (absent: all projects only). */
  cwd?: string;
  search: (query: string, cwd: string | undefined, onResult: (r: SessionSearchHits) => void) => Promise<SessionsSearchResult>;
  open: (sessionId: string, hit: SearchHit, query: string) => void;
};

/** Message hits as rows; below them (project scope) the row that searches all projects. */
export const messageItems = (m: MessageSearch, messages: Messages, setAll: (all: boolean) => void): PaletteItem[] => {
  const group = grp(m.error ? "app.palette.groupMessagesFailed" : !m.done ? "app.palette.groupMessagesSearching" : m.done.stopped === "time" || m.done.stopped === "bytes" ? "app.palette.groupMessagesStopped" : "app.palette.groupMessages");
  const rows = m.results.flatMap((r) =>
    r.hits.map((h) => ({ id: `msg:${r.sessionId}:${h.messageId}`, ...group, title: r.title || t("app.palette.untitled"), cwd: r.cwd, snippet: { text: cleanSnippet(h.snippet), query: m.query }, run: () => messages.open(r.sessionId, h, m.query) })),
  );
  return !m.all && messages.cwd ? [...rows, { id: "msg:all", ...group, title: t("app.palette.searchAllProjects"), keep: true, run: () => setAll(true) }] : rows;
};
