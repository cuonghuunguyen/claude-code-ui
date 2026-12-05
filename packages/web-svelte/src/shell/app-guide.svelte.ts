// Guide slice: the first-use tour (docs/spec.md "First-use guide"): the per-browser state, the automatic start, the run (App.tsx 499-504, 898-906, 3730-3795).
import { autoChapter, decideFirstUse, finishRun, GUIDE_KEY, isVisible, loadGuide, parseGuide, restartGuide, saveGuide, settled, skipGuide, wasFreshBrowser, withStep, type ChapterId, type GuideHost, type GuideState } from "@web/guide.ts";
import { chaptersOf, stepById, stepsFor } from "@web/guide-steps.ts";
import { shownState } from "@web/store.ts";
import { NEW_TAB } from "@web/tabs.ts";
import { shownPrompt } from "@/components/app/config-dialog.svelte";
import { keymap } from "@/lib/runes/keymap.svelte";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, GuideSlice } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createGuide(app: App): GuideSlice {
  /** The per-browser state, decided once after the first session list. */
  let state: GuideState | undefined;
  let decided = false;
  let ready = $state.raw(false);
  let step: string | undefined;
  let run = $state.raw<GuideSlice["guideRun"]>();
  const specOf = keymap();

  // The tour gets its key text only from here (the user's keymap, not the palette rows).
  const guideHost: GuideHost = {
    // The user's own bindings (a rebound or removed key shows as such).
    keyOf: (id) => specOf(id),
    openProject: () => ((app.ui.drawer = false), (app.actions.openingProject = "open")),
    openSettings: () => (app.cmds.settingsOpen = true),
    openShortcuts: () => (app.cmds.shortcutsOpen = true),
    closeDrawer: () => (app.ui.drawer = false),
  };

  /** The first list of this page decides: a fresh browser on a daemon with no projects gets the tour, anything else is only offered it. */
  function decide(projects: number) {
    if (decided) return;
    // A dialog open now (a pairing flow) postpones the decision to the next page load.
    decided = true;
    let g = loadGuide();
    if (!g && !document.querySelector('[aria-modal="true"]')) saveGuide((g = decideFirstUse(wasFreshBrowser(), projects)));
    state = g;
    ready = !!g;
  }

  const startRun = (chapter: ChapterId, from?: "settings" | "palette") => {
    const ids = stepsFor(chapter, { session: !!app.ws.shown, git: app.panels.isGit, narrow: !app.ui.wide(768) }).map((s) => s.id);
    const at = state?.step;
    run = { n: (run?.n ?? 0) + 1, ids, chapters: chaptersOf(ids), start: at && ids.includes(at) ? at : undefined, from };
  };

  // Settings > Help & about > Restart guide and the palette's "Show guide": both chapters pending again, from the first step.
  function startGuide(from?: "settings" | "palette") {
    state = restartGuide(state ?? decideFirstUse(false, 0));
    saveGuide(state);
    ready = true;
    if (from === "settings") app.cmds.settingsOpen = false;
    app.ui.drawer = false;
    startRun("basics", from);
  }

  function endGuide(outcome: "done" | "skipped") {
    const s = state;
    if (s && run) {
      state = outcome === "done" ? finishRun(s, run.chapters) : skipGuide(s);
      saveGuide(state);
    }
    run = undefined;
    step = undefined;
    if (outcome === "skipped") app.ui.setToast(t("app.main.tourClosed"));
  }

  // An automatic start waits for the shown session (a reload restores its tab a moment after the list) and its git status, so the run's step count is final (a restored tab that never shows: 3 s at most).
  let waited = $state.raw(false);
  watch(
    () => ready,
    () => {
      if (!ready) return;
      const timer = setTimeout(() => (waited = true), 3000);
      return () => clearTimeout(timer);
    },
  );
  const sessionIdle = $derived(!!app.ws.shown && shownState(app.ws.view) === "idle");
  const settledNow = $derived(app.ws.shown ? app.panels.gitChecked === app.ws.shown.cwd : !app.ws.activeId || app.ws.activeId === NEW_TAB || waited);
  watch(
    () => [ready, run, sessionIdle, settledNow],
    () => {
      if (!ready || run || !state || !settledNow) return;
      const chapter = autoChapter(state, { session: sessionIdle });
      if (chapter) startRun(chapter);
    },
  );
  // The shown session's tab closed (another client) while "Your session" showed: the tour is over.
  watch(
    () => !!app.ws.shown,
    () => {
      if (run && !app.ws.shown && step && stepById(step)?.chapter === "session") endGuide("done");
    },
  );
  // Another tab of this profile finished or skipped the tour: this one ends it too.
  $effect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== GUIDE_KEY) return;
      const s = parseGuide(e.newValue, false);
      if (!settled(s)) return;
      state = s;
      run = undefined;
    };
    addEventListener("storage", onStorage);
    return () => removeEventListener("storage", onStorage);
  });

  return {
    get guideRun() {
      return run;
    },
    guideHost,
    decide,
    startGuide,
    endGuide,
    onStep(id) {
      step = id;
      if (state) saveGuide((state = withStep(state, id)));
    },
    // Started from Settings: the focus goes back to its button (a closed drawer has none on a phone: the prompt box).
    // Started from the palette: back to where it was opened from, else the prompt box, else the New session button.
    returnFocus() {
      if (run?.from === "settings") return () => [...document.querySelectorAll<HTMLElement>('[data-testid="open-settings"]')].find((b) => isVisible(b)) ?? shownPrompt();
      if (run?.from !== "palette") return undefined;
      return () => {
        const o = app.cmds.paletteOpener;
        // Opened with nothing focused and no session shown: the New session button, so the focus is never lost to the page.
        return o instanceof HTMLElement && o !== document.body && o.isConnected && isVisible(o) ? o : (shownPrompt() ?? [...document.querySelectorAll<HTMLElement>('[data-testid="tab-new"]')].find((b) => isVisible(b)));
      };
    },
  };
}
