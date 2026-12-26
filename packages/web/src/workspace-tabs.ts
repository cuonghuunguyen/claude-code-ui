// The tabs of each Workspace in this browser (docs/spec.md "Layout"): the keys of the tabs, pins, split, closed stack and active tab, with ":<id>" for a
// workspace. All keeps the keys the tabs were always under. The docked map is shared by all.
import { type ClosedTab, loadClosed, saveClosed } from "./closed-tabs.ts";
import { type Split, loadSplit, saveSplit } from "./split.ts";
import { loadPinned, loadTabs, savePinned, saveTabs } from "./tabs.ts";
import { type Persist, type WorkspaceState, persistToStorage } from "./workspace-layout.ts";
import { ALL } from "./workspaces.ts";

export type SavedTabs = { tabs: string[]; pinned: string[]; split: Split | undefined; closed: ClosedTab[]; active: string | undefined };

export const ACTIVE = "claude-ui.active-tab";
/** The stored tabs mark a workspace as shown in this browser. */
export const TABS = "claude-ui.tabs";
export const suffix = (id: string) => (id === ALL ? "" : `:${id}`);

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeActive = (at: string, id: string | undefined) => {
  try {
    if (id) localStorage.setItem(ACTIVE + at, id);
  } catch {
    // Storage is full or off.
  }
};

/** Undefined: this workspace was never shown in this browser. */
export function loadSaved(id: string): SavedTabs | undefined {
  const at = suffix(id);
  if (at && read(TABS + at) === null) return undefined;
  return { tabs: loadTabs(at), pinned: loadPinned(at), split: loadSplit(at), closed: loadClosed(at), active: read(ACTIVE + at) ?? undefined };
}

export function saveSaved(id: string, s: SavedTabs) {
  const at = suffix(id);
  saveTabs(s.tabs, at);
  savePinned(s.pinned, at);
  saveSplit(s.split, at);
  saveClosed(s.closed, at);
  writeActive(at, s.active);
}

/** Writes what a layout step changed, under the workspace the layout holds (`held`), never under the one the window is about to show. */
export function persistFor(held: () => string): Persist {
  let last = suffix(held());
  return (prev, next) => {
    const at = suffix(held());
    // The first write under another workspace stores everything: what it starts with may equal what the window showed before.
    const base = at === last ? prev : ({ docked: prev.docked } as WorkspaceState);
    last = at;
    persistToStorage(base, next, at);
    // No tab shown (a load without a hash): the stored active tab stays for the next switch.
    if (base.active !== next.active) writeActive(at, next.active);
  };
}

/** The first switch to a workspace in this browser: the tabs of All that belong to it. */
export function seed(all: SavedTabs, member: (tab: string) => boolean): SavedTabs {
  const tabs = all.tabs.filter(member);
  return { tabs, pinned: all.pinned.filter((t) => tabs.includes(t)), split: all.split?.ids.every((t) => tabs.includes(t)) ? all.split : undefined, closed: [], active: all.active && tabs.includes(all.active) ? all.active : tabs[0] };
}

/** The workspaces with stored tabs (All is not listed). */
export function savedIds(): string[] {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(`${TABS}:`))
      .map((k) => k.slice(TABS.length + 1));
  } catch {
    return [];
  }
}

/** Every stored layout, All's too. */
export const savedLayouts = () => [ALL, ...savedIds()].map((id) => loadSaved(id)!);
