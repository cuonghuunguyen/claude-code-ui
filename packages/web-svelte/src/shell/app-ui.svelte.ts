// UI slice: toast, drawer, sidebar, theme, focus (App.tsx 527-545, 570, 576-586, 656, 1557-1563, 2987, 3036).
import { SIDEBAR_WIDTH_KEY, loadNumber } from "@web/app-shell.ts";
import { copyFailText } from "@web/copy-text.ts";
import { applyTheme, loadPref, type ThemePref } from "@web/theme.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, ToastInput, ToastState, UiSlice } from "./app-types.ts";
import { pageFocused, watch } from "./runes.svelte.ts";

export function createUi(_app: App): UiSlice {
  let toast = $state.raw<ToastState>();
  let toastKey = 0;
  let drawer = $state(false);
  let sidebar = $state(true);
  // Wide screens: the sidebar's width, dragged on its edge; kept per browser. The narrow-screen drawer is min(85vw, 360px).
  let sidebarWidth = $state(loadNumber(SIDEBAR_WIDTH_KEY, 288));
  let theme = $state<ThemePref>(loadPref());
  const focused = pageFocused();

  watch(
    () => sidebarWidth,
    () => {
      try {
        localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
      } catch {
        // Storage blocked: the width lasts until the page reloads.
      }
    },
  );
  watch(
    () => theme,
    () => applyTheme(theme),
  );

  // Every toast is its own element (a key): a closing one cannot clear the next, and the same text restarts the timer.
  function setToast(input: ToastInput) {
    toast = input === undefined ? undefined : { key: ++toastKey, ...(typeof input === "string" ? { message: input } : input) };
  }

  return {
    get toast() {
      return toast;
    },
    get toastKey() {
      return toastKey;
    },
    setToast,
    closeToast: () => setToast(undefined),
    get drawer() {
      return drawer;
    },
    set drawer(v) {
      drawer = v;
    },
    get sidebar() {
      return sidebar;
    },
    set sidebar(v) {
      sidebar = v;
    },
    get sidebarWidth() {
      return sidebarWidth;
    },
    set sidebarWidth(v) {
      sidebarWidth = v;
    },
    get theme() {
      return theme;
    },
    set theme(v) {
      theme = v;
    },
    get focused() {
      return focused.current;
    },
    /** Copies to the clipboard, which the browser offers on HTTPS and localhost only. */
    copyText(text, what) {
      const fail = () => setToast(copyFailText(text));
      if (!text || !navigator.clipboard) return fail();
      navigator.clipboard.writeText(text).then(() => setToast(t(what === "session ID" ? "app.main.copiedSessionId" : what === "cwd path" ? "app.main.copiedCwd" : what === "transcript" ? "app.main.copiedTranscript" : what === "message" ? "app.main.copiedMessage" : what === "path" ? "app.main.copiedPath" : "app.main.copiedRelativePath")), fail);
    },
    wide: (px) => window.matchMedia(`(min-width: ${px}px)`).matches,
  };
}
