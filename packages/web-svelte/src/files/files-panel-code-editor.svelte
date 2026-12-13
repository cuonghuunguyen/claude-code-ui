<script lang="ts" module>
  import { EditorView } from "codemirror";
  import { setEditorOf } from "@web/find-in-files.ts";

  // Find in files reads the selection of the focused editor through this (find-in-files.ts has no CodeMirror of its own).
  setEditorOf((el) => EditorView.findFromDOM(el));
</script>

<script lang="ts">
  // The CodeMirror view of one file. `readOnly`, `tabbable` (content reachable by Tab) and `line` (first line shown) serve the popup viewer; the files tab sets none.
  import { basicSetup } from "codemirror";
  import { EditorState, Prec } from "@codemirror/state";
  import { keymap } from "@codemirror/view";
  import { untrack } from "svelte";
  import { blameBase, blameEffects } from "@web/blame-gutter.ts";
  import type { BlameEntry } from "@web/blame.ts";
  import { loadLanguage } from "@web/code-theme.ts";
  import { docText, lineBreaks, replaceDoc } from "@web/editor-doc.ts";
  import type { EditorStore } from "@web/editor-store.ts";
  import { baseName } from "@web/paths.ts";
  import { dark as darkRune } from "@/lib/runes/theme.svelte";
  import { chrome, darkC, editorKeys, languageC, wiringC, type EditorSel } from "@web/files-panel-editor.ts";

  interface Props {
    path: string;
    doc: string;
    /** Annotate (GH-564): the gutter's entries (null: no gutter) and the click on a commit. */
    blame?: { entries: BlameEntry[] | null; onOpen: (hash: string) => void };
    /** The shared editor store: the view parks its state (cursor, undo history) here on unmount and takes it back on mount. */
    store?: EditorStore;
    /** The mounted view (the selection menu and Alt+K read it); one ref per mounted editor. */
    viewRef: { current: EditorView | undefined };
    onChange: (doc: string) => void;
    onSave: () => void;
    onSend?: (state: EditorState) => void;
    /** The main selection after each change of it or of the document (undefined when empty). */
    onSelect?: (sel: EditorSel | undefined) => void;
    readOnly?: boolean;
    tabbable?: boolean;
    line?: number;
    /** The cursor goes to this line when `key` changes (or on mount); `onGoto` then clears it. */
    goto?: { line: number; key: number };
    onGoto?: () => void;
  }

  let { path, doc, blame, store, viewRef, onChange, onSave, onSend, onSelect, readOnly, tabbable, line, goto, onGoto }: Props = $props();

  let host = $state<HTMLDivElement | null>(null);
  let view: EditorView | undefined;
  let reported = untrack(() => doc);
  const isDark = darkRune();
  // Notifies only when the path changes: the prop reads through the tab object, which every edit replaces.
  const pathNow = $derived(path);

  $effect(() => {
    const parent = host;
    const p = pathNow;
    if (!parent) return;
    return untrack(() => {
      // One state per tab outlives its views: Files tab and file dialog share it through the store. The compartments are module-level
      // because a parked state holds them; the wiring (keys, change listener) is reconfigured to this mount's callbacks.
      const wiring = () => [
        Prec.high(keymap.of(editorKeys({ onSave: () => onSave(), onSend: onSend && ((s) => onSend?.(s)) }))),
        EditorView.updateListener.of((u) => {
          if (u.selectionSet || u.docChanged) {
            const m = u.state.selection.main;
            onSelect?.(m.empty ? undefined : { from: m.from, to: m.to, head: m.head });
          }
          if (!u.docChanged) return;
          reported = docText(u.state);
          onChange(reported);
        }),
      ];
      const dk = isDark.current;
      // Read once: the cleanup runs after the tab closed, when the prop getter (the closed tab) no longer resolves.
      const ro = !!readOnly;
      const parkedState = ro ? undefined : store?.takeParked(p);
      const v = new EditorView({
        parent,
        ...(parkedState
          ? { state: parkedState }
          : {
              doc,
              extensions: [
                basicSetup,
                blameBase,
                lineBreaks(doc),
                wiringC.of(wiring()),
                languageC.of([]),
                chrome,
                darkC.of(EditorView.darkTheme.of(dk)),
                ro ? EditorState.readOnly.of(true) : [],
                tabbable ? EditorView.contentAttributes.of({ tabindex: "0", "aria-label": `${baseName(p)}, read-only` }) : [],
              ],
            }),
      });
      // The restored view starts at line 1: scroll to the restored cursor.
      if (parkedState) v.dispatch({ effects: [wiringC.reconfigure(wiring()), darkC.reconfigure(EditorView.darkTheme.of(dk)), EditorView.scrollIntoView(v.state.selection.main.head, { y: "center" })] });
      view = viewRef.current = v;
      if (line && !parkedState) {
        const l = v.state.doc.line(Math.min(line, v.state.doc.lines));
        v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "start" }) });
      }
      let live = true;
      loadLanguage(p)?.then((l) => live && v.dispatch({ effects: languageC.reconfigure(l) }));
      return () => {
        live = false;
        if (!ro) store?.park(p, v.state);
        v.destroy();
        if (view === v) view = undefined;
        if (viewRef.current === v) viewRef.current = undefined;
      };
    });
  });

  $effect(() => {
    const key = goto?.key;
    untrack(() => {
      const v = view;
      if (!v || !goto || key === undefined) return;
      const l = v.state.doc.line(Math.max(1, Math.min(goto.line, v.state.doc.lines)));
      v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "center" }) });
      v.focus();
      onGoto?.();
    });
  });

  // Annotate: after a remount too (the parked state keeps its markers, the host passes the current entries).
  $effect(() => {
    const entries = blame?.entries ?? null;
    void path;
    void host;
    untrack(() => {
      const v = view;
      if (v && !readOnly) v.dispatch({ effects: blameEffects(v.state.doc, entries, (h) => blame?.onOpen(h)) });
    });
  });

  $effect(() => {
    const dk = isDark.current;
    view?.dispatch({ effects: darkC.reconfigure(EditorView.darkTheme.of(dk)) });
  });

  // A reload from disk (clean tab or "Reload from disk").
  $effect(() => {
    const d = doc;
    untrack(() => {
      const v = view;
      if (!v || d === reported) return;
      reported = d;
      v.dispatch(replaceDoc(v.state, d));
    });
  });
</script>

<!-- 16px on narrow screens: iOS zooms into smaller focused text. -->
<div bind:this={host} class="min-h-0 flex-1 overflow-hidden text-base lg:text-[13px]" data-testid="code-editor"></div>
