// Changes to the stored tabs of workspaces that the window does not show (a lazy chunk). The layout store has edited the shown one already, so a change
// here finds nothing left to do in it.
import { ownerOf } from "./pane-ref.ts";
import { replaceTab, NEW_TAB } from "./tabs.ts";
import { ACTIVE, type SavedTabs, TABS, loadSaved, savedIds, saveSaved, suffix } from "./workspace-tabs.ts";
import { ALL } from "./workspaces.ts";

/** One stored layout: written only when `f` changes it. */
function editSaved(id: string, f: (s: SavedTabs) => SavedTabs) {
  const s = loadSaved(id);
  const next = s && f(s);
  if (next && next !== s) saveSaved(id, next);
}
const editAll = (f: (s: SavedTabs) => SavedTabs) => [ALL, ...savedIds()].forEach((id) => editSaved(id, f));

/** `s` without the tabs `stays` refuses; the same object when it has none. */
function without(s: SavedTabs, stays: (tab: string) => boolean): SavedTabs {
  if (s.tabs.every(stays) && s.closed.every((c) => stays(c.id))) return s;
  const tabs = s.tabs.filter(stays);
  return { tabs, pinned: s.pinned.filter(stays), split: s.split?.ids.every(stays) ? s.split : undefined, closed: s.closed.filter((c) => stays(c.id)), active: s.active && stays(s.active) ? s.active : tabs[0] };
}

/** Removed or deleted sessions leave every workspace. */
export const forgetOwners = (gone: ReadonlySet<string>) => editAll((s) => without(s, (t) => !gone.has(ownerOf(t))));

/** The tab of session `from` shows `to` instead, in its place (/clear). */
export const renameTab = (from: string, to: string) =>
  editAll((s) => {
    if (!s.tabs.includes(from)) return s;
    const swap = (t: string) => (t === from ? to : t);
    return { ...s, tabs: replaceTab(s.tabs, from, to), pinned: [...new Set(s.pinned.map(swap))], split: s.split && { ...s.split, ids: s.split.ids.map(swap) }, active: s.active && swap(s.active) };
  });

/** A first message sent from workspace `id` got its session while the window showed another. */
export const placeSession = (id: string, session: string) => editSaved(id, (s) => ({ ...s, tabs: replaceTab(s.tabs, NEW_TAB, session), active: session }));

/** A link added `tab` to a workspace it does not belong to. */
export const unlink = (id: string, tab: string) => editSaved(id, (s) => without(s, (t) => t !== tab));

/** The stored tabs of workspaces that are not in `ids` (deleted) go. */
export function keepSaved(ids: string[]) {
  for (const id of savedIds())
    if (!ids.includes(id))
      try {
        for (const k of [TABS, "claude-ui.pinned-tabs", "claude-ui.split", "claude-ui.closed-tabs", ACTIVE]) localStorage.removeItem(k + suffix(id));
      } catch {
        // Storage is off: nothing is stored.
      }
}
