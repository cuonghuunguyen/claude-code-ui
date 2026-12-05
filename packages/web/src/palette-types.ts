import { t, type Key } from "./i18n.ts";

/** The `groupId` and translated `group` of a catalog-named group. */
export const grp = (key: Key) => ({ groupId: key, group: t(key) });

export type PaletteItem = {
  id: string;
  /** Stable id of the group (a catalog key): groups, orders and limits rows; `group` is only its translated label. */
  groupId: string;
  group: string;
  title: string;
  description?: string;
  /** Shortcut spec (shortcuts.ts), shown as keybind chips. */
  keys?: string;
  checked?: boolean;
  /** Listed only for a typed query, e.g. sessions older than the recent ones. */
  searchOnly?: boolean;
  /** Session rows, like OpenCode's: project avatar, open-tab marker, relative time. */
  cwd?: string;
  open?: boolean;
  meta?: string;
  /** File rows: the path, shown as dir + name. */
  path?: string;
  /** Message hits: the text around the match, shown with the match highlighted in place of `description`. */
  snippet?: { text: string; query: string };
  /** Shown dimmed and not chosen (a rule with nothing to close). */
  disabled?: boolean;
  /** Choosing runs it without closing the palette. */
  keep?: boolean;
} & ({ run: () => void } | { page: { placeholder: string; items: PaletteItem[] } });
