// Pure helpers and class strings of sidebar.tsx for Svelte.
import type { SessionState } from "@claude-ui/protocol";
import { t } from "@web/i18n.ts";
import type { ParsedQuery } from "@web/session-filters.ts";
import { projectIs, stateName } from "@web/sessions.ts";

/** What follows the last `/` or `\` (a branch tail, a folder name). */
export const lastSegment = (p: string) => p.split(/[\\/]/).pop()!;

/** Row actions on a desktop pointer: no width is reserved for them, they appear over the end of the row on hover or focus with a fade so the text under them does not clash; a click on the fade reaches the row (the span ignores the pointer, its buttons do not). Touch and narrow screens reserve the width (always visible). */
export const OVERLAY = "md:pointer-events-none md:*:pointer-events-auto md:bg-linear-to-l md:from-secondary md:from-75% md:to-transparent md:pl-4 max-md:bg-none pointer-coarse:bg-none pointer-coarse:pl-0";

/** The look of an icon button (tabs-bar.tsx ICON_BUTTON, a React-only module); `aria-disabled` keeps it focusable and its tooltip readable. */
export const ICON_BUTTON =
  "grid size-7 shrink-0 cursor-pointer place-items-center max-md:size-11 pointer-coarse:size-11 rounded-md text-faint outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-secondary aria-pressed:text-foreground aria-pressed:shadow-[inset_0_-2px_0_var(--foreground)] aria-expanded:bg-secondary aria-expanded:text-foreground aria-expanded:shadow-[inset_0_-2px_0_var(--foreground)] [&_svg]:size-4 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-faint";

/** Only running and needs input get a label next to the title. */
export const stateLabel = (st: SessionState) => (st === "running" || st === "needs_input" ? stateName(st) : undefined);
/** Left padding by depth: project group, worktree row or workers of a group, workers of a worktree row. */
export const PAD = ["pl-7", "pl-12", "pl-17"] as const;
export type Depth = 0 | 1 | 2;

/** The empty-list text for a search: names the project of a single `project` tag. */
export function emptySearch(query: ParsedQuery, archived: boolean, projects: string[]) {
  const { tags, text } = query;
  const project = tags.length === 1 && tags[0]!.key === "project" ? tags[0]!.value : undefined;
  if (tags.length && !project) return t(archived ? "sidebar.noFilterMatchArchived" : "sidebar.noFilterMatch");
  if (!project) return t(archived ? "sidebar.noMatchArchived" : "sidebar.noMatchSession", { text });
  if (!projects.some((p) => projectIs(p, project))) return t("sidebar.noProjectNamed", { project });
  return text ? t(archived ? "sidebar.noInProjectMatchArchived" : "sidebar.noInProjectMatch", { project, text }) : t(archived ? "sidebar.noInProjectArchived" : "sidebar.noInProject", { project });
}
