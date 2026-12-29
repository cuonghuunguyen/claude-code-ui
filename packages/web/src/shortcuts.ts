// App keyboard shortcuts, OpenCode's default keybinds (`mod` = Cmd on macOS, Ctrl elsewhere) where a browser lets the page have them.

import { IS_DESKTOP } from "./desktop.ts";

export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export type ShortcutGroup = "General" | "Tabs" | "Panels" | "Session" | "Prefix";
export type Shortcut = { id: string; title: string; group: ShortcutGroup; /** Default spec; none: an unbound command the user may bind (key promoter, GH-234). */ key?: string; mac?: string; /** Default in the desktop app, where the page receives the combos a browser keeps for its own tabs. */ desktop?: string };

const gotoTab = (n: number): Shortcut => ({ id: `tab.goto${n}`, title: `Go to tab ${n}`, group: "Tabs", key: `alt+${n}`, mac: `ctrl+${n}`, desktop: `mod+${n}` });

/**
 * Every app shortcut with its default (`mod` = Cmd on macOS, Ctrl elsewhere; `mac`: the macOS default when it differs). Ids are the palette command ids.
 * Each default (when it has one) has Ctrl, Cmd or Alt (shortcuts.test.ts), so it fires in the prompt box and never takes typed text. A user may rebind them (keymap.ts).
 */
export const SHORTCUTS: Shortcut[] = [
  { id: "palette.open", title: "Command palette", group: "General", key: "mod+k" },
  { id: "palette.alt", title: "Command palette (second key)", group: "General", key: "mod+shift+p" },
  { id: "file.open", title: "Open file", group: "General", key: "mod+p" },
  { id: "file.openPath", title: "Open file by path…", group: "General" },
  { id: "find.files", title: "Find in files", group: "General", key: "mod+shift+f" },
  { id: "replace.files", title: "Replace in files", group: "General" },
  { id: "settings.open", title: "Open settings", group: "General", key: "mod+," },
  { id: "shortcuts.open", title: "Keyboard shortcuts", group: "General", key: "mod+/" },
  { id: "notifications.focus", title: "Go to notifications", group: "General", key: "mod+alt+n" },
  { id: "assistant.toggle", title: "Toggle Assistant", group: "General", key: "mod+alt+a" },
  { id: "workspace.switch", title: "Switch workspace", group: "General", key: "mod+alt+o" },
  { id: "workspace.new", title: "New workspace", group: "General" },
  { id: "workspace.edit", title: "Edit workspace", group: "General" },
  // No default key: listed in Keyboard shortcuts as "Not set" so the user can bind them (the key promoter offers it).
  { id: "focus.open", title: "Open Focus", group: "General" },
  { id: "scheduled.open", title: "Open Scheduled", group: "General" },
  { id: "scheduled.new", title: "New scheduled task", group: "General" },
  { id: "awake.toggle", title: "Toggle keep screen awake", group: "General" },
  { id: "guide.start", title: "Show guide", group: "General" },
  { id: "mcp.open", title: "MCP servers", group: "General" },
  { id: "skills.open", title: "Slash commands", group: "General" },
  { id: "shells.open", title: "Background tasks", group: "Session" },
  { id: "plugins.open", title: "Manage plugins", group: "General" },
  { id: "addons.open", title: "Manage addons", group: "General" },
  // GH-1476: palette commands without a default key, bindable.
  { id: "project.new", title: "New project", group: "General" },
  { id: "project.clone", title: "Clone repository", group: "General" },
  { id: "session.new", title: "New session", group: "Tabs", key: "mod+shift+s", desktop: "mod+t" },
  // The browser keeps Ctrl+Tab and Ctrl+W (OpenCode's other tab keys) for its own tabs.
  { id: "tab.prev", title: "Previous tab", group: "Tabs", key: "mod+alt+arrowleft", desktop: "ctrl+shift+tab" },
  { id: "tab.next", title: "Next tab", group: "Tabs", key: "mod+alt+arrowright", desktop: "ctrl+tab" },
  { id: "tab.close", title: "Close tab", group: "Tabs", key: "mod+alt+w", desktop: "mod+w" },
  { id: "tab.closeGroup", title: "Close tab group", group: "Tabs", key: "mod+alt+shift+w" },
  // No default key (VS Code's are chords, the free combos are taken here): "Not set" in Keyboard shortcuts, bindable (GH-359).
  { id: "tab.closeOthers", title: "Close other tabs", group: "Tabs" },
  { id: "tab.closeRight", title: "Close tabs to the right", group: "Tabs" },
  { id: "tab.closeAll", title: "Close all tabs", group: "Tabs" },
  { id: "tab.pin", title: "Pin or unpin tab", group: "Tabs" },
  // Clean up tabs (GH-378): no default key, bindable.
  { id: "tab.cleanup", title: "Clean up tabs…", group: "Tabs" },
  { id: "tab.cleanup.idle", title: "Close idle tabs", group: "Tabs" },
  { id: "tab.cleanup.finished", title: "Close finished tabs", group: "Tabs" },
  { id: "tab.cleanup.archived", title: "Close tabs of archived or deleted sessions", group: "Tabs" },
  { id: "tab.cleanup.unused1h", title: "Close tabs not used for 1 hour", group: "Tabs" },
  { id: "tab.cleanup.unused1d", title: "Close tabs not used for 1 day", group: "Tabs" },
  { id: "tab.cleanup.unused7d", title: "Close tabs not used for 7 days", group: "Tabs" },
  { id: "tab.cleanup.workers", title: "Close worker tabs", group: "Tabs" },
  // Split view (GH-356): Ctrl+Alt+Arrow is layout-independent (Ctrl+Alt+\ and ] are AltGr characters on Czech and German keyboards).
  { id: "split.right", title: "Split right", group: "Panels" },
  { id: "split.down", title: "Split down", group: "Panels" },
  { id: "split.next", title: "Focus next split", group: "Panels", key: "mod+alt+arrowup" },
  { id: "split.prev", title: "Focus previous split", group: "Panels" },
  { id: "split.join", title: "Join splits", group: "Panels" },
  { id: "tab.reopen", title: "Reopen closed tab", group: "Tabs", key: "alt+shift+t", mac: "ctrl+shift+t", desktop: "mod+shift+t" },
  // Ctrl/Cmd+1..9 belong to the browser's tabs; Alt+digit is free on Windows and Linux, Ctrl+digit on macOS.
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(gotoTab),
  { id: "tab.gotoLast", title: "Go to last tab", group: "Tabs", key: "alt+9", mac: "ctrl+9", desktop: "mod+9" },
  { id: "focus.next", title: "Next waiting request", group: "Session", key: "mod+alt+arrowdown" },
  { id: "sidebar.toggle", title: "Toggle sidebar", group: "Panels", key: "mod+b" },
  { id: "panel.toggle", title: "Toggle side panel", group: "Panels", key: "mod+shift+r" },
  { id: "filetree.toggle", title: "Toggle file tree", group: "Panels", key: "mod+\\" },
  { id: "plan.show", title: "Show plan", group: "Panels" },
  { id: "pane.files", title: "Show files", group: "Panels", key: "mod+shift+e" },
  { id: "pane.changes", title: "Show changes", group: "Panels", key: "mod+shift+g" },
  { id: "pane.graph", title: "Show git graph", group: "Panels", key: "mod+shift+h" },
  // IntelliJ's Ctrl+K and Ctrl+Shift+K; elsewhere Ctrl+K is the command palette (mod+k), so Alt there.
  { id: "git.commit", title: "Commit", group: "Panels", key: "alt+k", mac: "ctrl+k" },
  { id: "git.push", title: "Push", group: "Panels", key: "alt+shift+k", mac: "ctrl+shift+k" },
  // GH-722: 1.3.0 git, file and account commands; no default key, bindable.
  { id: "git.rollback", title: "Rollback", group: "Panels" },
  { id: "git.branchNew", title: "New branch", group: "Panels" },
  { id: "git.checkout", title: "Checkout", group: "Panels" },
  { id: "git.checkoutSmart", title: "Smart checkout", group: "Panels" },
  { id: "git.stash", title: "Stash", group: "Panels" },
  { id: "git.annotate", title: "Annotate (Blame)", group: "Panels" },
  { id: "git.merge", title: "Merge", group: "Panels" },
  { id: "git.rebase", title: "Rebase", group: "Panels" },
  { id: "file.reveal", title: "Open in file manager", group: "General" },
  { id: "changes.addToPrompt", title: "Add to prompt", group: "Session" },
  { id: "changes.sendSelection", title: "Add selection to chat", group: "Session" },
  { id: "account.switch", title: "Switch Claude account", group: "Session" },
  { id: "signal.toggle", title: "Toggle signal only", group: "Panels", key: "mod+alt+s" },
  { id: "terminal.toggle", title: "Toggle terminal", group: "Panels", key: "ctrl+`" },
  { id: "terminal.new", title: "New terminal", group: "Panels", key: "ctrl+shift+`" },
  { id: "prompt.focus", title: "Focus prompt", group: "Session", key: "ctrl+l" },
  { id: "model.choose", title: "Change model", group: "Session", key: "mod+'" },
  { id: "shell.background", title: "Run in background", group: "Session", key: "mod+shift+b" },
  // GH-1476: palette commands without a default key, bindable.
  { id: "memory.open", title: "Instruction files", group: "Session" },
  { id: "status.open", title: "Status", group: "Session" },
  { id: "usage.open", title: "Usage", group: "Session" },
  { id: "session.rename", title: "Rename session", group: "Session" },
  { id: "session.quickCompact", title: "Quick compact", group: "Session" },
  { id: "session.export", title: "Export transcript", group: "Session" },
  { id: "session.popup", title: "Open session in popup window", group: "Session" },
  { id: "session.fork", title: "Fork session", group: "Session" },
  { id: "session.timeline", title: "Jump to message", group: "Session" },
  { id: "aside.ask", title: "Ask aside", group: "Session" },
  { id: "thinking.toggle", title: "Show or hide thinking", group: "Session" },
  { id: "timestamps.toggle", title: "Show or hide timestamps", group: "Session" },
  // tmux's prefix key: the next key picks a command (leader.ts).
  { id: "leader", title: "Prefix key", group: "Prefix", key: "alt+a" },
];

export const shortcutById = (id: string) => SHORTCUTS.find((s) => s.id === id);
/** The default spec on a platform; `app`: the desktop app (desktop.ts), where the page gets Cmd/Ctrl+W, T, 1..9 and Ctrl+Tab. */
export const defaultSpec = (s: Shortcut, mac = IS_MAC, app = IS_DESKTOP) => (app && s.desktop) || (mac && s.mac) || s.key;

/** Bound default specs by id on this platform (labels and tests); the user's own bindings are in keymap.ts. */
export const KEYS = Object.fromEntries(SHORTCUTS.flatMap((s) => { const k = defaultSpec(s); return k ? [[s.id, k]] : []; })) as Record<string, string>;

/** A spec's key and modifiers: the key follows the last "+", and a trailing "+" is the + key ("mod++" is Ctrl and +). */
export const parseSpec = (spec: string) => {
  const i = spec.endsWith("+") ? spec.length - 1 : spec.lastIndexOf("+") + 1;
  return { key: spec.slice(i), mods: new Set(spec.slice(0, i).split("+").filter(Boolean)) };
};

export function matchesKey(spec: string, e: KeyboardEvent, mac = IS_MAC) {
  const { key, mods } = parseSpec(spec);
  const ctrl = mods.has("ctrl") || (mods.has("mod") && !mac);
  const meta = mods.has("meta") || (mods.has("mod") && mac);
  if (e.ctrlKey !== ctrl || e.metaKey !== meta || e.shiftKey !== mods.has("shift") || e.altKey !== mods.has("alt")) return false;
  // AltGr typing a character (German AltGr+Q is "@", AltGr+7 is "{") is typing, never a shortcut.
  if (altGrChar(e, mac)) return false;
  // Alt+number pad digits are a Windows Alt code in progress (Alt+0169 is "©"): no shortcut, so Alt+1 cannot jump to a tab on the way.
  if (isAltCode(e, mac)) return false;
  // Digits and ` are recorded by their physical key (keymap.ts specFromEvent), and the layout changes e.key on them with any modifier
  // (Czech Alt+1 and macOS Ctrl+1 are "+", AZERTY Ctrl+1 is "&", AZERTY Ctrl+` is "²", Shift+` is "~"): the physical key decides, and only
  // the spec of that key matches, so one press never fires two specs (Czech Alt+1 is alt+1, not alt++).
  if (/^Digit\d$/.test(e.code) || e.code === "Backquote") return CODES[key] === e.code;
  const k = e.key === " " ? "space" : e.key.toLowerCase();
  if (k === key) return true;
  // macOS Option changes e.key (Option+W is "∑"): with Alt a letter matches by its physical key.
  // macOS only: elsewhere Ctrl+Alt is also AltGr, whose typed character (AltGr+W is "|" on a Hungarian layout) must not fire a shortcut.
  return mac && e.altKey && /^[a-z]$/.test(key) && e.code === `Key${key.toUpperCase()}`;
}

const CODES: Record<string, string> = { "`": "Backquote", ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), `Digit${n}`])) };

/** Number pad operators: AltGr does not change them on the layouts tested, so Ctrl+Alt with one is a shortcut. */
const NUMPAD_OPS = new Set(["NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal"]);

/** Off macOS, Alt (alone) with a number pad digit: a Windows Alt code (Alt+0169 types "©"). */
export const isAltCode = (e: KeyboardEvent, mac = IS_MAC) => !mac && e.altKey && !e.ctrlKey && !e.metaKey && /^Numpad\d$/.test(e.code);

/**
 * Off macOS, Ctrl+Alt is AltGr: the character the press types ("@" for German AltGr+Q, "[" for Spanish AltGr+the key right of P, "Dead" for an accent),
 * or undefined when it is a shortcut. A layout's AltGr character cannot be told from its base character, so Ctrl+Alt counts as a shortcut only on
 * an ASCII letter, a digit key that types its digit, a named key (arrows, F2, End), Space or a number pad operator. Any other character
 * counts as AltGr: AZERTY Ctrl+Alt+&, Russian Ctrl+Alt+Л, and US Ctrl+Alt+/ too.
 */
export function altGrChar(e: KeyboardEvent, mac = IS_MAC) {
  if (mac || !e.ctrlKey || !e.altKey) return undefined;
  if (e.key === "Dead") return e.key;
  if ([...e.key].length !== 1 || /^[a-z0-9 ]$/i.test(e.key) || NUMPAD_OPS.has(e.code)) return undefined;
  return e.key;
}

/** Canonical form of a spec for comparing: `mod` resolved for the platform, modifiers in a fixed order. */
export function canon(spec: string, mac = IS_MAC) {
  const { key, mods } = parseSpec(spec);
  const has = (m: string) => mods.has(m) || (mods.has("mod") && m === (mac ? "meta" : "ctrl"));
  return [...["ctrl", "meta", "alt", "shift"].filter(has), key].join("+");
}

const NAMES: Record<string, [mac: string, other: string]> = {
  mod: ["⌘", "Ctrl"],
  ctrl: ["⌃", "Ctrl"],
  meta: ["⌘", "Meta"],
  shift: ["⇧", "Shift"],
  alt: ["⌥", "Alt"],
  arrowleft: ["←", "←"],
  arrowright: ["→", "→"],
  arrowup: ["↑", "↑"],
  arrowdown: ["↓", "↓"],
  escape: ["Esc", "Esc"],
  enter: ["↵", "Enter"],
  tab: ["⇥", "Tab"],
};

/** One label per key, for keybind chips: ["Ctrl", "Shift", "P"] or ["⌘", "⇧", "P"]; none for an unbound command. */
export const keyLabels = (spec: string | undefined, mac = IS_MAC) =>
  !spec ? [] : spec.split(/\+(?!$)/).map((k) => NAMES[k]?.[mac ? 0 : 1] ?? k.toUpperCase());

/** A spec as one hint string for a button label: "Ctrl+Shift+P", "⌘⇧P" on macOS. */
export const keyText = (spec?: string) => (spec ? keyLabels(spec).join(IS_MAC ? "" : "+") : "");

/** A button label with its key hint, "New terminal (Ctrl+Shift+`)"; the bare label when the binding is removed. */
export const withKey = (label: string, spec?: string) => (spec ? `${label} (${keyText(spec)})` : label);
