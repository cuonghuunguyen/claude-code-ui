// Popup window (docs/spec.md "Popup window", ADR 0018): a browser window with its own page and Hub connection that shows one session, pane or item. Pure helpers: the URL, window features and geometry, and the registry the main window reads to know which popups live.
import { identityOf, isPaneRef, parseRef } from "./pane-ref.ts";

/** Where a popup returns to: a main tab, the side or bottom dock, or the Aside overlay (an Aside popup). */
export type PopupFrom = "main" | "side" | "bottom" | "aside";
/** An Aside popup also carries what the main window knew of it: its owner session, the question part its timeline starts at, its title. */
export type AsideInfo = { owner: string; from: string; title: string };
/** `identity`: what "already open" compares (the main window computes it: `terminal@/folder`, the session id), also the window name and registry key. */
export type PopupTarget = { target: string; from: PopupFrom; identity: string; aside?: AsideInfo };
/** GH-1265: a session Popup window has the side and bottom panel; pane and Aside windows do not. */
export const hasDocks = (p: PopupTarget | undefined): boolean => !!p && !p.aside && p.from !== "aside" && !isPaneRef(p.target);
export const POPUP_PATH = "/popup";
const FROMS: readonly PopupFrom[] = ["main", "side", "bottom", "aside"];

export const popupUrl = (target: string, from: PopupFrom, opts: { identity?: string; aside?: AsideInfo } = {}): string =>
  `${POPUP_PATH}?t=${encodeURIComponent(target)}&from=${from}${opts.identity && opts.identity !== target ? `&i=${encodeURIComponent(opts.identity)}` : ""}${opts.aside ? `&o=${encodeURIComponent(opts.aside.owner)}&q=${encodeURIComponent(opts.aside.from)}&n=${encodeURIComponent(opts.aside.title)}` : ""}`;

/** The popup page's target, or undefined for the normal app (any other path, a missing or junk target). */
export function parsePopupUrl(loc: { pathname: string; search: string }): PopupTarget | undefined {
  if (loc.pathname.replace(/\/+$/, "") !== POPUP_PATH) return undefined;
  const q = new URLSearchParams(loc.search);
  const target = q.get("t");
  if (!target || !isTarget(target)) return undefined;
  const from = q.get("from") as PopupFrom | null;
  const f: PopupFrom = from && FROMS.includes(from) ? from : "main";
  const owner = q.get("o");
  const identity = q.get("i") || target;
  return f === "aside" && owner ? { target, from: f, identity, aside: { owner, from: q.get("q") ?? "", title: q.get("n") ?? "" } } : { target, from: f, identity };
}
/** GH-1264: the page a Popup window shows while its Aside is forked (`aside.open` not answered yet); the main window then navigates it to the Aside's URL. `title`: the question's first line. */
export const pendingAsideUrl = (title: string): string => `${POPUP_PATH}?pending=aside&n=${encodeURIComponent(title)}`;
export function parsePendingPopup(loc: { pathname: string; search: string }): { title: string } | undefined {
  if (loc.pathname.replace(/\/+$/, "") !== POPUP_PATH) return undefined;
  const q = new URLSearchParams(loc.search);
  return q.get("pending") === "aside" ? { title: q.get("n") ?? "" } : undefined;
}
/** The Aside title the daemon gives a question (its first line, 80 characters): what the pending window shows. */
export const asideTitle = (question: string): string => question.split("\n")[0]!.trim().slice(0, 80);
const UUID = /^[0-9a-f-]{36}$/;
/** A session id (uuid or an OpenCode `ses_…` id) or a pane ref. */
const isTarget = (t: string): boolean => parseRef(t) !== undefined || UUID.test(t) || /^ses_[A-Za-z0-9]+$/.test(t);

/** The geometry key: sessions and Asides, every pane kind (an addon pane per view), a file, an artifact. */
export function popupKind(target: string, from?: PopupFrom): string {
  const r = parseRef(target);
  if (!r) return from === "aside" ? "aside" : "session";
  return r.kind;
}

/** What "already popped out" compares: the session id, or the pane identity (`<kind>@<cwd>` for per-folder kinds). */
export const popupIdentity = (target: string, cwdOf: (owner: string) => string | undefined): string => identityOf(target, cwdOf);
export const windowName = (identity: string): string => `claude-ui-popup:${identity}`;

export type Geometry = { x: number; y: number; w: number; h: number };
export const DEFAULT_SIZE = { w: 900, h: 700 };
/** GH-1265: a session window opens wide enough for the docks (1024 px and up) the first time. */
export const SESSION_SIZE = { w: 1280, h: 800 };
export const defaultSize = (kind: string): { w: number; h: number } => (kind === "session" ? SESSION_SIZE : DEFAULT_SIZE);
const MIN = { w: 320, h: 240 };
type ScreenBox = { availWidth: number; availHeight: number; availLeft?: number; availTop?: number };

/** `window.open` features: a stored or default size, clamped to the screen, centred when there is no stored position. `at`: a drop point (drag-out) that overrides the position. */
export function windowFeatures(geom: Geometry | undefined, screen: ScreenBox, at?: { x: number; y: number }, size = DEFAULT_SIZE): string {
  const w = Math.round(Math.min(Math.max(geom?.w ?? size.w, MIN.w), screen.availWidth));
  const h = Math.round(Math.min(Math.max(geom?.h ?? size.h, MIN.h), screen.availHeight));
  const left0 = screen.availLeft ?? 0;
  const top0 = screen.availTop ?? 0;
  const px = at?.x ?? geom?.x ?? left0 + (screen.availWidth - w) / 2;
  const py = at?.y ?? geom?.y ?? top0 + (screen.availHeight - h) / 2;
  const left = Math.round(Math.min(Math.max(px, left0), left0 + screen.availWidth - w));
  const top = Math.round(Math.min(Math.max(py, top0), top0 + screen.availHeight - h));
  return `popup,width=${w},height=${h},left=${left},top=${top}`;
}

const GEOM_KEY = "claude-ui.popupGeometry";
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Never throws: bad input reads as empty. */
export function loadGeometry(): Record<string, Geometry> {
  try {
    const v = JSON.parse(localStorage.getItem(GEOM_KEY) ?? "null") as Record<string, Partial<Geometry>> | null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, Geometry> = {};
    for (const [k, g] of Object.entries(v)) if (g && num(g.x) && num(g.y) && num(g.w) && num(g.h) && g.w > 0 && g.h > 0) out[k] = { x: g.x, y: g.y, w: g.w, h: g.h };
    return out;
  } catch {
    return {};
  }
}
export function saveGeometry(kind: string, g: Geometry): void {
  try {
    localStorage.setItem(GEOM_KEY, JSON.stringify({ ...loadGeometry(), [kind]: g }));
  } catch {
    // Storage blocked: the next popup of this kind opens at the default.
  }
}

const REG_KEY = "claude-ui.popups";
export const STALE_MS = 15_000;
export type PopupEntry = { target: string; from: PopupFrom; owner: string; at: number };
export type Registry = Record<string, PopupEntry>;
const entryOk = (e: Partial<PopupEntry> | undefined): e is PopupEntry => !!e && typeof e.target === "string" && typeof e.owner === "string" && num(e.at) && FROMS.includes(e.from as PopupFrom);
/** Never throws; entries older than 15 s (a crashed popup never removed its own) are dropped. */
export function livePopups(now: number, raw?: string | null): Registry {
  try {
    const v = JSON.parse((raw === undefined ? localStorage.getItem(REG_KEY) : raw) ?? "null") as Record<string, Partial<PopupEntry>> | null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Registry = {};
    for (const [id, e] of Object.entries(v)) if (entryOk(e) && now - e.at <= STALE_MS) out[id] = e;
    return out;
  } catch {
    return {};
  }
}
const write = (r: Registry) => {
  try {
    if (Object.keys(r).length) localStorage.setItem(REG_KEY, JSON.stringify(r));
    else localStorage.removeItem(REG_KEY);
  } catch {
    // Storage blocked: the main window cannot see its popups.
  }
};
export function registerPopup(identity: string, e: Omit<PopupEntry, "at">, now: number): void {
  write({ ...livePopups(now), [identity]: { ...e, at: now } });
}
export function unregisterPopup(identity: string, now: number): void {
  const r = livePopups(now);
  delete r[identity];
  write(r);
}
export const REGISTRY_KEY = REG_KEY;

/** An Aside popup that went away without being kept (the window was closed by the browser): the main window discards the Aside after a grace time unless the popup came back. */
export const GONE_KEY = "claude-ui.popupGone";
export type Gone = { identity: string; target: string; at: number };
export const markGone = (g: Gone): void => {
  try {
    localStorage.setItem(GONE_KEY, JSON.stringify(g));
  } catch {
    // Storage blocked: the daemon's idle reaper deletes the Aside.
  }
};
export function parseGone(raw: string | null): Gone | undefined {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<Gone> | null;
    return v && typeof v.identity === "string" && typeof v.target === "string" && num(v.at) ? { identity: v.identity, target: v.target, at: v.at } : undefined;
  } catch {
    return undefined;
  }
}

/** The BroadcastChannel a popup uses to ask a main window to take its target back. */
export const POPUP_CHANNEL = "claude-ui.popup";
export type PopupMsg = { type: "return"; target: string; from: PopupFrom; id: string; aside?: AsideInfo } | { type: "returned"; id: string } | { type: "close"; identity: string };
export const MAIN_WINDOW_KEY = "claude-ui.mainWindow";
/** Marks this page the main window the popups talk to (the last focused one). */
export const claimMainWindow = (pageId: string): void => {
  try {
    localStorage.setItem(MAIN_WINDOW_KEY, pageId);
  } catch {
    // Storage blocked: every main page answers (the popup closes on the first reply).
  }
};
export const isMainWindow = (pageId: string): boolean => {
  try {
    const v = localStorage.getItem(MAIN_WINDOW_KEY);
    return v === null || v === pageId;
  } catch {
    return true;
  }
};

/** A drag that ended on no drop target (`dropEffect` none) with the pointer outside the window: drag-out. Where the browser reports 0/0 the pointer reads as inside: no popup (acceptable). */
export function droppedOutside(e: { dataTransfer: { dropEffect: string } | null; clientX: number; clientY: number }, win: { innerWidth: number; innerHeight: number }): boolean {
  if (!e.dataTransfer || e.dataTransfer.dropEffect !== "none") return false;
  return e.clientX < 0 || e.clientY < 0 || e.clientX > win.innerWidth || e.clientY > win.innerHeight;
}

/** The drag type of a popup's header: dropped on a main window it gives the target back (Chromium carries custom types between windows). */
export const POPUP_DRAG_TYPE = "application/x-claude-ui-popup";
export type PopupDrag = { target: string; from: PopupFrom; aside?: AsideInfo };
export const popupDragData = (d: PopupDrag): string => JSON.stringify(d);
export function parsePopupDrag(raw: string | undefined): PopupDrag | undefined {
  try {
    const v = JSON.parse(raw || "null") as Partial<PopupDrag> | null;
    if (!v || typeof v.target !== "string" || !isTarget(v.target) || !FROMS.includes(v.from as PopupFrom)) return undefined;
    const a = v.aside;
    return { target: v.target, from: v.from as PopupFrom, ...(a && typeof a.owner === "string" && { aside: { owner: a.owner, from: String(a.from ?? ""), title: String(a.title ?? "") } }) };
  } catch {
    return undefined;
  }
}

/** The user opened a Popup window before (an Aside opens its own). */
export const popupUsed = (): boolean => Object.keys(loadGeometry()).some((k) => k !== "aside");
