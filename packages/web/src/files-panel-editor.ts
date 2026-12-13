// Pure parts of the files panel's editor (no React): keymap, chrome theme, selection rect, the compartments a parked state holds. Shared by the React and the Svelte panel.
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, type KeyBinding } from "@codemirror/view";
import { gotoLine } from "@codemirror/search";
import { selectLine } from "@codemirror/commands";
import { syntaxHighlighting } from "@codemirror/language";
import { matchesKey } from "./shortcuts.ts";
import { syntaxStyle } from "./code-theme.ts";

/** Panel width from which the tree sits beside the editor (Tailwind's `@2xl`, the Changes tab's list rule); below it the tree is a drawer. */
export const TREE_BESIDE_PX = 672;
export const TREE_WIDTH_KEY = "claude-ui.filesTreeWidth";

/** Keys the editor owns: handled here, so the app's shortcuts (defaultPrevented) leave them alone. */
export const editorKeys = ({ onSave, onSend }: { onSave: () => void; onSend?: (state: EditorState) => void }): KeyBinding[] => [
  // Not key: "Mod-s": CodeMirror drops Shift for a letter key, so Ctrl+Shift+S typed as "s" (Caps Lock) would save instead of New session.
  { any: (_, e) => matchesKey("mod+s", e) && (e.preventDefault(), onSave(), true) },
  // VS Code's Ctrl+L, also on Linux and Windows (CodeMirror has Alt-L there); without it Ctrl+L would be the app's Focus prompt.
  { key: "Mod-l", preventDefault: true, run: selectLine },
  // Claude Code's shortcut for inserting an @-mention of the selection.
  ...(onSend ? [{ key: "Alt-k", preventDefault: true, run: (v: EditorView) => (onSend(v.state), true) }] : []),
  // VS Code's Go to Line, also on Linux and Windows where basicSetup's Ctrl+G is find next (still F3); on macOS Cmd+G stays find next.
  { key: "Ctrl-g", preventDefault: true, run: gotoLine },
];

/** Editor chrome on the app tokens (the panel is a card); `darkTheme` still drives CodeMirror's base theme for what is not listed here (search matches). */
export const chromeTheme = {
  "&": { height: "100%", color: "var(--foreground)", backgroundColor: "var(--card)" },
  // The diff's text metrics (@pierre/diffs: 13px mono on 20px lines, 8px above and below, tab size 2). Below lg 16px / 24px stays: iOS zooms into smaller focused text.
  ".cm-scroller": { fontFamily: "var(--font-mono, monospace)", lineHeight: "20px" },
  ".cm-content": { caretColor: "var(--foreground)", padding: "8px 0", tabSize: "2" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  // Gutter like the diff's: no rule, line numbers in --diffs-fg-number's mix, numbers 1ch apart from the code and at least 3ch wide.
  ".cm-gutters": { backgroundColor: "var(--card)", color: "color-mix(in lab, var(--foreground) 65%, var(--card))", borderRight: "none" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 1ch", minWidth: "3ch" },
  // Annotate gutter (GH-564): hash, date and author of the commit of the line, a run of one commit labelled once; 24ch (12ch below md: hash and start of the date).
  ".cm-blame": { width: "24ch", flexShrink: "0", fontStyle: "normal" },
  ".cm-blame .cm-gutterElement": { boxSizing: "border-box", width: "24ch", padding: "0 1ch", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  ".cm-blame-mark": { cursor: "pointer", display: "block", overflow: "hidden", textOverflow: "ellipsis", outlineOffset: "-1px" },
  ".cm-blame-mark:focus-visible": { outline: "2px solid var(--ring)" },
  ".cm-blame-none": { fontStyle: "italic", cursor: "default", opacity: "0.8" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--accent)" },
  ".cm-activeLineGutter": { color: "var(--foreground)" },
  // Autocomplete and other tooltips: the look of the prompt's command picker (bg-popover, border, shadow-md, rounded rows). Selected row: OpenCode's raised-hover background as --secondary plus a --foreground left bar, so keyboard selection reaches 3:1.
  ".cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { padding: "4px", fontFamily: "var(--font-mono, monospace)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "2px 6px", borderRadius: "6px" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { background: "var(--secondary)", color: "var(--secondary-foreground)", boxShadow: "inset 2px 0 0 var(--foreground)", borderRadius: "0 6px 6px 0" },
  ".cm-completionDetail": { color: "var(--muted-foreground)" },
  // Search panel (Ctrl+F): rows search + buttons / options / replace + buttons, the field shrinks first, down to the 280px panel minimum.
  ".cm-panels": { backgroundColor: "var(--card)", color: "var(--foreground)" },
  ".cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel.cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    paddingRight: "20px",
    accentColor: "var(--foreground)",
    "&::before, &::after": { content: '""', flexBasis: "100%", order: "1" },
    "&::after": { order: "3" },
    "& br": { display: "none" },
    "& label": { order: "2" },
    "& [name=replace], & [name=replaceAll]": { order: "4" },
    "& .cm-textfield": { flex: "1 1 6em", minWidth: "0" },
  },
  ".cm-textfield": { backgroundColor: "transparent", color: "inherit", border: "1px solid var(--input)", borderRadius: "4px" },
  ".cm-button": { backgroundImage: "none", backgroundColor: "var(--secondary)", color: "var(--secondary-foreground)", border: "1px solid var(--border)", borderRadius: "4px" },
  // Go to line (Ctrl+G) dialog.
  ".cm-dialog": { backgroundColor: "var(--card)", color: "var(--foreground)", borderTop: "1px solid var(--border)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px" },
  "@media (width < 48rem)": { ".cm-blame, .cm-blame .cm-gutterElement": { width: "12ch" } },
  "@media (width < 64rem)": { ".cm-scroller": { lineHeight: "24px" } },
  // Touch: 44px targets (the repo's pointer-coarse rule). The close button joins the options row instead of narrowing the search field.
  "@media (pointer: coarse)": {
    ".cm-tooltip.cm-tooltip-autocomplete > ul": { maxHeight: "calc(5 * 44px + 8px)" },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { minHeight: "44px", display: "flex", alignItems: "center" },
    ".cm-panel.cm-search .cm-button": { minHeight: "44px", minWidth: "44px" },
    ".cm-panel.cm-search": { paddingRight: "6px" },
    ".cm-panel.cm-search .cm-textfield": { minHeight: "44px", fontSize: "16px", flexBasis: "4em" },
    ".cm-panel.cm-search label": { minHeight: "44px", display: "inline-flex", alignItems: "center" },
    ".cm-dialog .cm-textfield": { minHeight: "44px", fontSize: "16px" },
    ".cm-dialog .cm-button, .cm-dialog-close": { minHeight: "44px", minWidth: "44px" },
    ".cm-panel.cm-search [name=close]": { position: "static", order: "2", marginLeft: "auto", minWidth: "44px", minHeight: "44px" },
  },
};

export const chrome = [
  EditorView.theme(chromeTheme),
  syntaxHighlighting(syntaxStyle),
];

/** The editor's main selection when it is not empty (`head`: the end the user moved last). */
export type EditorSel = { from: number; to: number; head: number };

/** The line box at `pos` as a viewport rect; undefined when that line is outside the editor's visible area. */
export function editorHeadRect(v: EditorView | undefined, pos: number): DOMRect | undefined {
  let c: ReturnType<EditorView["coordsAtPos"]> = null;
  try {
    c = v && pos <= v.state.doc.length ? v.coordsAtPos(pos) : null;
  } catch {
    // No layout (not attached yet).
  }
  if (!v || !c) return undefined;
  const clip = v.scrollDOM.getBoundingClientRect();
  if (clip.height > 0 && (c.bottom < clip.top || c.top > clip.bottom)) return undefined;
  return new DOMRect(c.left, c.top, Math.max(c.right - c.left, 1), c.bottom - c.top);
}

export const languageC = new Compartment();
export const darkC = new Compartment();
export const wiringC = new Compartment();
