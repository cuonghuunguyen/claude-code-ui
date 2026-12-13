// Pure helpers of the App shell (App.tsx and the Svelte shell share them).
import type { Worktree, WorktreeStatusResult } from "@claude-ui/protocol";
import { BLOCK_TEXT } from "./cleanup.ts";
import { t as tt } from "./i18n.ts";
import { isPaneRef } from "./pane-ref.ts";
import { keepsBranch, removeWorktreeText, timeAgo } from "./sessions.ts";
import { emptySession } from "./store.ts";
import { FOCUS_TAB, NEW_TAB, tabFromHash } from "./tabs.ts";

export const TERMINAL_KEY = "claude-ui.terminalOpen";
export const PANEL_HIDDEN_KEY = "claude-ui.sidePanelHidden";
export const FILE_TREE_HIDDEN_KEY = "claude-ui.fileTreeHidden";
export const TERMINAL_HEIGHT_KEY = "claude-ui.terminalHeight";
export const SIDEBAR_WIDTH_KEY = "claude-ui.sidebarWidth";

/** The active tab lives in the URL hash, so a reload reopens it. */
export const hashTab = () => tabFromHash(location.hash);

export const lastSegment = (p: string) => p.split(/[\\/]/).pop()!;

export type RemovingWt = { project: string; path: string; branch: string; status?: WorktreeStatusResult; cached?: WorktreeStatusResult; checking: boolean; error?: string };

/** The remove dialog's text: Checking… (with the cached status and its age when there is one), the reason when blocked, the error, or the counts. */
export function removeDialogText(w: RemovingWt | undefined, worktrees: Record<string, Worktree[]>) {
  if (!w) return "";
  const text = (st: WorktreeStatusResult) => removeWorktreeText(st, { keepsBranch: keepsBranch(worktrees[w.project], w.path, st) });
  if (w.error !== undefined) return w.error;
  if (w.checking) return w.cached ? (w.cached.checkedAt ? tt("app.main.checkedAgo", { text: text(w.cached), time: timeAgo(w.cached.checkedAt) }) : tt("app.main.checkingCached", { text: text(w.cached) })) : tt("app.main.checkingEllipsis"); // an older daemon sends no checkedAt
  if (w.status?.safety === "blocked") return tt("app.main.worktreeBlocked", { branch: w.status.branch, reason: BLOCK_TEXT[w.status.blocked!] });
  return w.status ? text(w.status) : "";
}

export const loadFlag = (key: string) => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
export const saveFlag = (key: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked: the state lasts until the page reloads.
  }
};
export const loadNumber = (key: string, fallback: number) => {
  try {
    return Number(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
};
/** `r` without the entry of `id`. */
export const without = <T>(r: Record<string, T>, id: string) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== id));

/** The session in the URL hash; none for the new-session tab, the Focus page and a pane tab (`plan:<session>`). */
export const hashId = () => {
  const t = hashTab();
  return t && t !== NEW_TAB && t !== FOCUS_TAB && !isPaneRef(t) ? t : undefined;
};

export const pageFocusedNow = () => document.visibilityState === "visible" && document.hasFocus();

/** Stable empty view for a session tab shown before its subscribe reply (the memoized pane must not re-render for a fresh object). */
export const EMPTY_VIEW = emptySession();
