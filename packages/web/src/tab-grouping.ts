// Tab grouping setting (docs/spec.md "Layout"): how the titlebar strip groups open tabs; kept per browser.
import type { Worktree } from "@claude-ui/protocol";
import { mergedProject, projectCwd, projectOf, type MergeContext } from "./sessions.ts";
import { projectName } from "./tabs.ts";
import { t } from "./i18n.ts";

export type TabGrouping = "project" | "worktree" | "none";
export const TAB_GROUPINGS: { value: TabGrouping; label: string }[] = [
  { value: "project", get label() { return t("settings.tabs.byProject"); } },
  { value: "worktree", get label() { return t("settings.tabs.byWorktree"); } },
  { value: "none", get label() { return t("settings.tabs.none"); } },
];

/** Group of a tab: `key` (the strip's group and collapse key, "" = no chip), chip `label`, `sub` (tooltip headline "<project> · <branch>" in worktree grouping), `color` (cwd whose avatar color the chip takes). */
export type TabGroup = { key: string; label: string; sub?: string; color: string; /** A merged project that spans several Sides (GH-1051): its tabs show their Side badge. */ multiSide?: boolean };

/** `merge` (the sidebar's merge setting on): by project, the projects of one repository on several Sides or clones are one group, as in the sidebar. */
export function tabGroup(cwd: string | undefined, mode: TabGrouping, worktrees: Record<string, Worktree[]> = {}, merge?: MergeContext): TabGroup {
  if (!cwd || mode === "none") return { key: "", label: "", color: "" };
  const c = projectCwd(cwd);
  const project = projectOf(c, worktrees);
  if (mode === "project") {
    const m = merge && mergedProject(project, merge);
    return m ? { key: m.key, label: projectName(m.primary), color: m.primary, ...(m.multiSide && { multiSide: true }) } : { key: project, label: projectName(project), color: project };
  }
  const w = Object.values(worktrees)
    .flat()
    .find((x) => x.path === c);
  return { key: c, label: projectName(c), sub: w && `${projectName(project)} · ${w.branch ?? projectName(c)}`, color: project };
}

const KEY = "claude-ui.tabGrouping";

export function loadTabGrouping(): TabGrouping {
  try {
    const v = localStorage.getItem(KEY);
    return v === "worktree" || v === "none" ? v : "project";
  } catch {
    return "project";
  }
}

export function saveTabGrouping(g: TabGrouping) {
  try {
    if (g === "project") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, g);
  } catch {
    // Storage blocked: the choice lasts for this page.
  }
}

const COMPACT = "claude-ui.tabCompact";

/** Compact tabs: every group drawn as its chip only (md and up); kept per browser. */
export function loadTabCompact(): boolean {
  try {
    return localStorage.getItem(COMPACT) === "1";
  } catch {
    return false;
  }
}

export function saveTabCompact(on: boolean) {
  try {
    if (on) localStorage.setItem(COMPACT, "1");
    else localStorage.removeItem(COMPACT);
  } catch {
    // Storage blocked: the choice lasts for this page.
  }
}
