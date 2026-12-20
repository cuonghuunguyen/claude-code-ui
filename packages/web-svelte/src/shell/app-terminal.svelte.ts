// Terminal slice: availability per folder, the dock terminal's mount rules, terminal tabs (home = main), loud and quiet opens, login and run requests
// (App.tsx 431, 2537-2578 (terminal part), 2579-2636 (termHome, termKeep, termMounted), 2637-2687, 2946-2969, 3236-3240, 3588-3615, 3708-3718).
import { pre } from "./app-pre.svelte.ts";
import type { TerminalListResult } from "@claude-ui/protocol";
import { paneLabel, loadPaneTabs, type DockArea } from "@web/layout.ts";
import { kindOf, ownerOf, paneTabFor } from "@web/pane-ref.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { App, TermSlice } from "./app-types.ts";
import { watch } from "./runes.svelte.ts";

export function createTerm(app: App): TermSlice {
  // GH-430: the terminal shows only where its folder has running shells (`hasShells`, per cwd, from terminal.list) or after an active
  // open / a deliberate move on this page (`termWanted`); it starts a shell only after an active open (`spawnFor`: the cwd to ensure one for).
  let hasShells = $state.raw<Record<string, boolean>>({});
  let termWanted = $state.raw<ReadonlySet<string>>(new Set());
  let spawnFor = $state<string>();
  /** The Claude login terminal was asked for (RawPart's button, Settings > Claude account): the terminal panel starts it once it shows. */
  let loginAsk = $state(false);
  /** A shell fence's "Run in terminal": the terminal panel types the command once it shows. */
  let runAsk = $state.raw<{ command: string; n: number }>();
  let terminalTick = $state(0);
  let termFocusReq = $state(0);
  const panelCwd = () => app.panels.panelCwd;

  // While a folder's shells are unknown the last known answer stays (no collapse and remount for one terminal.list round trip).
  let lastAvail = false;
  const termAvail = $derived.by(() => {
    const cwd = panelCwd();
    const known = !!cwd && (hasShells[cwd] !== undefined || termWanted.has(cwd));
    if (known) lastAvail = hasShells[cwd!] === true || termWanted.has(cwd!);
    return known ? lastAvail : lastAvail && !!cwd;
  });
  // An active open (the user asked for the terminal) shows it loud (focus on the shell); any other show starts quiet.
  let activeOpen = false;
  watch(
    () => [panelCwd(), app.conn.status],
    () => {
      const cwd = panelCwd();
      if (!cwd || app.conn.status !== "connected") return;
      let live = true;
      app.conn.client!.request<TerminalListResult>({ type: "terminal.list", cwd }).then(
        (r) => {
          if (!live) return;
          const any = !!r.terminals?.length;
          if (hasShells[cwd] !== any) hasShells = { ...hasShells, [cwd]: any };
          // Its shells ended elsewhere (another browser, a daemon restart): no empty terminal for this folder unless an open is pending.
          if (!any && spawnFor !== cwd) unwant(cwd);
        },
        () => {},
      );
      return () => void (live = false);
    },
  );
  watch(
    () => panelCwd(),
    () => {
      spawnFor = undefined;
      activeOpen = false;
    },
  );
  // GH-1328: an agent opened a terminal (terminal_open): its folder has a running shell now, so the Terminal pane shows without a click.
  $effect(() => {
    const client = app.conn.status === "connected" ? app.conn.client : undefined;
    return client?.onTerminal((m) => {
      if (m.type === "terminal.opened" && !hasShells[m.cwd]) hasShells = { ...hasShells, [m.cwd]: true };
    });
  });
  const unwant = (cwd: string) => void (termWanted.has(cwd) && (termWanted = new Set([...termWanted].filter((c) => c !== cwd))));
  const wantTerminal = (cwd: string) => void (termWanted.has(cwd) || (termWanted = new Set(termWanted).add(cwd)));
  /** An active open (Toggle terminal, New terminal, a click on the Terminal pane tab): the terminal shows and starts a shell if the folder has none. */
  const askTerminal = () => {
    const cwd = panelCwd();
    if (!cwd) return;
    wantTerminal(cwd);
    spawnFor = cwd;
    activeOpen = true;
  };

  // The terminal stays mounted (hidden) while another pane of its open area is selected, so switching tabs keeps it as it was.
  const termHome = $derived(app.panels.homeOf("terminal"));
  const termDock = $derived<DockArea>(termHome === "side" ? "side" : "bottom"); // only read where termHome is a dock area
  const termAreaOpen = $derived(app.ws.lg && (termHome === "side" || termHome === "bottom") && !app.popups.poppedPane("terminal") && (termDock === "side" ? app.panels.sideShown : app.panels.bottomShown));
  // `termKeep`: it has shown and its area has stayed open since; it resets when the area hides, so hiding unmounts it.
  const termShows = $derived(app.panels.shows("terminal"));
  let termKeep = $state(false);
  watch(
    () => [termShows, termAreaOpen],
    () => void (termKeep = termShows || (termKeep && termAreaOpen)),
  );
  const termMounted = $derived(termShows || (termKeep && termAreaOpen));
  // Hidden again: a pending open request (spawn, loud show) is void, so a later passive show spawns and focuses nothing.
  watch(
    () => termMounted,
    () => {
      if (termMounted) return;
      spawnFor = undefined;
      activeOpen = false;
    },
  );

  // GH-397: terminal tabs (home = main). One TerminalPanel per open tab, mounted once shown. `termCarry`: the folder whose dock terminal
  // moved into a tab; that tab shows `hosts.terminal`, so the move never remounts its xterm. `termLoud`: the tab an explicit request
  // (Ctrl+`, New terminal, a click on its strip tab) is for; any other show is quiet (GH-382). `termReq`: per-tab New terminal / focus counters.
  let termCarry = $state<string>();
  let termSeen = $state.raw<ReadonlySet<string>>(new Set());
  // A terminal in the other split mounts too (a restored split): React set it during render, so it is `$effect.pre`.
  const visibleKey = $derived(app.split.visibleIds.join());
  pre(() => {
    visibleKey;
    app.ws.tabs;
    const unseen = app.split.visibleIds.filter((id): id is string => kindOf(id ?? "") === "terminal" && !termSeen.has(id!));
    if (unseen.length) termSeen = new Set([...termSeen, ...unseen]);
  });
  let termLoud = $state<string>();
  pre(() => {
    if (termLoud && termLoud !== app.ws.activeId) termLoud = undefined;
  });
  // A pending explicit request (its panel may mount late, GH-382) ends at the user's next key or pointer press: later navigation must not focus the shell.
  $effect(() => {
    if (!termLoud) return;
    const done = () => (termLoud = undefined);
    const kinds = ["keydown", "pointerdown"] as const;
    for (const k of kinds) window.addEventListener(k, done, true);
    return () => kinds.forEach((k) => window.removeEventListener(k, done, true));
  });
  let termReq = $state.raw<Record<string, { add: number; focus: number }>>({});
  let termSpawn = $state<string>();
  const termTabs = $derived(termHome === "main" ? app.ws.tabs.filter((tab) => kindOf(tab) === "terminal" && termSeen.has(tab)) : []);
  const carryRef = $derived(termTabs.find((tab) => termCarry !== undefined && app.ws.cwdOfOwner(ownerOf(tab)) === termCarry));
  const termHosts = new Map<string, HTMLDivElement>();
  const hostOf = (ref: string) => {
    let el = termHosts.get(ref);
    if (!el) (el = document.createElement("div"), (el.style.display = "contents"), (el.dataset.paneHost = ref), termHosts.set(ref, el));
    return el;
  };
  watch(
    () => app.ws.tabs,
    () => {
      const tabs = app.ws.tabs;
      [...termHosts.keys()].forEach((k) => tabs.includes(k) || termHosts.delete(k));
      if (![...termSeen].every((k) => tabs.includes(k))) termSeen = new Set([...termSeen].filter((k) => tabs.includes(k)));
    },
  );
  const termBump = (ref: string, k: "add" | "focus") => {
    if (ref === carryRef) return void (k === "add" ? terminalTick++ : termFocusReq++);
    termReq = { ...termReq, [ref]: { add: termReq[ref]?.add ?? 0, focus: termReq[ref]?.focus ?? 0, [k]: (termReq[ref]?.[k] ?? 0) + 1 } };
  };

  // A terminal that shows because of a move stays quiet for that whole show (GH-382), not only until the next key: its code-split panel can mount (and want the shell focus)
  // long after the user pressed Tab. An explicit request ends the latch, also before the panel has mounted. GH-381: a terminal that shows at page load starts latched the same way.
  let moving = $state(loadPaneTabs().narrow === "terminal");
  $effect(() => {
    if (!moving) return;
    const done = () => (moving = false);
    const kinds = ["keydown", "pointerdown"] as const;
    for (const k of kinds) window.addEventListener(k, done, true);
    return () => kinds.forEach((k) => window.removeEventListener(k, done, true));
  });
  let termMoveShow = $state(false);
  // Render-phase `setState` of the React app (termShowsBefore, termAsk): before the DOM updates.
  let shownBefore: boolean | undefined;
  let askBefore = 0;
  pre(() => {
    const shows = termShows;
    const ask = termFocusReq + terminalTick;
    if (shownBefore === undefined) {
      shownBefore = shows;
      askBefore = ask;
      termMoveShow = shows;
      return;
    }
    if (shows !== shownBefore) {
      shownBefore = shows;
      termMoveShow = shows && (moving || !activeOpen);
    }
    if (ask !== askBefore) {
      askBefore = ask;
      termMoveShow = false;
    }
  });

  const focusTerminal = (ref: string) => {
    termLoud = ref;
    termBump(ref, "focus");
  };
  /** Explicit open of a terminal tab: the shell takes the focus; `spawn`: a shell starts if the folder has none; `add`: New terminal on the shown tab. */
  const loudTerminal = (ref: string, { spawn = true, add = false } = {}) => {
    if (add && ref === app.ws.activeId && termSeen.has(ref)) termBump(ref, "add");
    else if (spawn) termSpawn = ref;
    focusTerminal(ref);
    if (!app.ws.lg) app.panels.setPane("session");
    app.ws.openUi(ref);
    app.ws.store.dispatch({ type: "openPane", ref });
  };
  /** Ctrl+`, the terminal buttons, New terminal, the narrow switcher with home = main: the current session's project terminal tab. */
  const showTerminal = (add = false) => {
    const owner = app.panels.paneOwner;
    if (owner) return loudTerminal(paneTabFor(app.ws.store.get().tabs, "terminal", owner, app.ws.cwdOfOwner), { add });
    app.ui.setToast(t("app.main.openSessionToShow", { pane: paneLabel("terminal") }));
  };
  // Wide: the terminal pane wherever it lives (VS Code: Ctrl+` reveals the view); it shows -> its area hides. Narrow: the terminal pane.
  /** GH-1243: the terminal lives in a Popup window (its home, or popped out now): Ctrl+`, New terminal and login open or focus that window. */
  const popupTerminal = () => app.ws.lg && (termHome === "popup" || app.popups.poppedPane("terminal"));
  /** Reveals the terminal pane the way a login or a command needs it. */
  const revealFor = () => {
    if (termHome === "main") return showTerminal();
    if (popupTerminal()) return void app.popups.openKind("terminal");
    askTerminal();
    if (!app.ui.wide(1024)) return app.panels.setPane("terminal");
    if (app.panels.shows("terminal")) termFocusReq++;
    app.panels.reveal("terminal");
  };
  /** Log in to Claude: reveals the terminal pane and starts `claude auth login` in it (the daemon of the shown project runs it). */
  const openLogin = () => {
    if (!panelCwd()) return app.ui.setToast(t("app.login.noProject"));
    loginAsk = true;
    revealFor();
  };
  /** Run a command in the shown project's terminal: reveals the pane like the login does, the panel types the command. */
  const runInTerminal = (command: string) => {
    if (!panelCwd()) return app.ui.setToast(t("app.run.noProject"));
    runAsk = { command, n: (runAsk?.n ?? 0) + 1 };
    revealFor();
  };
  const toggleTerminal = () => {
    const pn = app.panels;
    if (termHome === "main") return showTerminal();
    if (popupTerminal()) return void app.popups.openKind("terminal");
    if (!app.ui.wide(1024)) return pn.pane === "terminal" ? pn.setPane("session") : (askTerminal(), pn.setPane("terminal"));
    if (!pn.inSight("terminal")) return (askTerminal(), pn.shows("terminal") && termFocusReq++, pn.reveal("terminal"));
    pn.openArea(termDock, false);
    app.ws.focusShownPrompt();
  };
  const newTerminal = () => {
    const pn = app.panels;
    if (termHome === "main") return showTerminal(true);
    if (popupTerminal()) return void app.popups.openKind("terminal");
    if (pn.inSight("terminal")) return void terminalTick++;
    askTerminal();
    // It may be the shown pane already, behind a maximized bottom panel: the shell takes the focus once it is in sight.
    if (pn.shows("terminal")) termFocusReq++;
    pn.reveal("terminal");
  };

  return {
    get terminalTick() {
      return terminalTick;
    },
    set terminalTick(v) {
      terminalTick = v;
    },
    get termFocusReq() {
      return termFocusReq;
    },
    set termFocusReq(v) {
      termFocusReq = v;
    },
    get loginAsk() {
      return loginAsk;
    },
    set loginAsk(v) {
      loginAsk = v;
    },
    get runAsk() {
      return runAsk;
    },
    set runAsk(v) {
      runAsk = v;
    },
    get hasShells() {
      return hasShells;
    },
    set hasShells(v) {
      hasShells = v;
    },
    get termWanted() {
      return termWanted;
    },
    set termWanted(v) {
      termWanted = v;
    },
    get spawnFor() {
      return spawnFor;
    },
    set spawnFor(v) {
      spawnFor = v;
    },
    get termAvail() {
      return termAvail;
    },
    get termHome() {
      return termHome;
    },
    get termDock() {
      return termDock;
    },
    get termMounted() {
      return termMounted;
    },
    get termTabs() {
      return termTabs;
    },
    get carryRef() {
      return carryRef;
    },
    get termCarry() {
      return termCarry;
    },
    set termCarry(v) {
      termCarry = v;
    },
    get termSpawn() {
      return termSpawn;
    },
    set termSpawn(v) {
      termSpawn = v;
    },
    get termSeen() {
      return termSeen;
    },
    get termLoud() {
      return termLoud;
    },
    get termReq() {
      return termReq;
    },
    get moving() {
      return moving;
    },
    set moving(v) {
      moving = v;
    },
    get termMoveShow() {
      return termMoveShow;
    },
    hostOf,
    wantTerminal,
    askTerminal,
    focusTerminal,
    loudTerminal,
    showTerminal,
    openLogin,
    runInTerminal,
    toggleTerminal,
    newTerminal,
  };
}
