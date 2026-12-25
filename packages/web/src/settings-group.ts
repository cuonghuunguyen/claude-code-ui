// The remembered Settings group, outside the dialog so App can set it (saveGroup) without importing the dialog (a lazy chunk).
const GROUP_KEY = "claude-ui.settingsGroup";
/** Groups merged into larger ones (GH-1078: 11 groups): a remembered old id, or an old id a caller asks for, opens the group that holds its section now. */
const MOVED: Record<string, string> = {
  timeline: "general",
  sending: "general",
  screen: "general",
  notifications: "general",
  keyboard: "general",
  addons: "general",
  changes: "layout",
  sidebar: "layout",
  tabs: "layout",
  terminal: "layout",
  focus: "sessions",
  chat: "sessions",
  terminalAccess: "sessions",
  inlineTask: "sessions",
  fork: "sessions",
  usageLimit: "sessions",
  account: "engines",
  claude: "engines",
  opencode: "engines",
  codex: "engines",
  chrome: "engines",
  git: "files",
  history: "files",
  "open-in-app": "files",
  performance: "help",
  about: "help",
  guide: "help",
};
/** The group that holds `id`'s section now (an id of today's groups is itself). */
export const groupOf = (id: string) => (Object.hasOwn(MOVED, id) ? MOVED[id]! : id);
export const loadGroup = () => {
  try {
    const id = localStorage.getItem(GROUP_KEY) ?? undefined;
    return id && groupOf(id);
  } catch {
    return undefined;
  }
};
export const storeGroup = (id: string) => {
  try {
    localStorage.setItem(GROUP_KEY, id);
  } catch {
    // Storage blocked: the group lasts while the page is open.
  }
};
/** Set by `saveGroup`: the next open lands on the stored group's settings, not on the list of groups (below md). */
let landOnGroup = false;
/** True once after `saveGroup`: the dialog opens on that group's settings. */
export const takeLandOnGroup = () => {
  const was = landOnGroup;
  landOnGroup = false;
  return was;
};
/** Settings opens at this group next time, on its settings also below md (also the Create worktree modal's "Open Settings › Jira", the model picker's "Connect a provider…"). */
export const saveGroup = (id: string) => {
  storeGroup(id);
  landOnGroup = true;
};


/** An event asking App to open Settings at a group (the commit box's "Open settings" link has no App callback). */
export const OPEN_SETTINGS_EVENT = "claude-ui:open-settings";
export const askSettings = (group: string) => dispatchEvent(new CustomEvent<string>(OPEN_SETTINGS_EVENT, { detail: group }));
