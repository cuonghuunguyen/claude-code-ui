// Terminal panel (OpenCode terminal-panel-v2): tabs "Terminal N" + "+", one xterm per terminal. The PTYs live in the daemon
// (terminals.ts), so a reconnect re-attaches and redraws from the daemon's scrollback.
import { MAX_TERMINAL_INPUT_BYTES } from "@claude-ui/protocol";
import type { TerminalAttachResult, TerminalCreateResult, TerminalInfo, TerminalListResult } from "@claude-ui/protocol";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "./terminal-font.css";
import { ContextMenu } from "@base-ui/react/context-menu";
import { MessageSquarePlusIcon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { connect, ConnectionStatus } from "./client.ts";
import { TERMINAL_FONT, loadTerminalFont, terminalFontSettled } from "./terminal-font.ts";
import { leavesTerminal, specOf } from "./keymap.ts";
import { withKey } from "./shortcuts.ts";
import { useT } from "./i18n-react.ts";
import { SelectionMenu, useMenuGate } from "./selection-menu.tsx";
import { ITEM, POPUP } from "./session-actions.tsx";
import { openContextMenuFromKey } from "./tab-menu.ts";
import { cellRect, selectionAnchorCell, terminalSnippet } from "./terminal-snippet.ts";
import { IconButton } from "./tabs-bar.tsx";
import { useColorTheme, useDark } from "./theme-react.ts";
import { terminalTheme } from "./themes.ts";

type Client = ReturnType<typeof connect>;

/** The selected terminal's ID per project folder (`{ [cwd]: id }`), so a reload selects it again. */
const ACTIVE_KEY = "claude-ui.terminalActive";
const readMap = (): Record<string, string> => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(ACTIVE_KEY) ?? "");
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {}; // Blocked, absent or the legacy plain id: the first terminal is selected.
  }
};
const storage = {
  get: (cwd: string) => readMap()[cwd],
  set: (cwd: string, id: string) => {
    try {
      // shortcut: one entry per folder ever opened, never pruned; prune to listed folders if the key grows large.
      localStorage.setItem(ACTIVE_KEY, JSON.stringify({ ...readMap(), [cwd]: id }));
    } catch {
      // Storage blocked: a reload selects the first terminal.
    }
  },
};

/**
 * Shows the folder's running shells. It starts one only while `ensure` is set (an active open: Toggle terminal, New terminal,
 * a click on the Terminal pane tab; GH-430) and the list has loaded empty; a page load, a tab or project switch (`cwd`) or a
 * reconnect to an empty list starts none. `onEnsured`: the request is settled (a shell exists or was started).
 * `onTerminals`: the number of shells changed after the list loaded. `onEmpty`: the last terminal was closed or its shell exited.
 */
/** `newTick`: bumped by the New terminal shortcut; each bump adds a terminal. */
export function TerminalPanel({
  client,
  status,
  cwd,
  onEmpty,
  newTick = 0,
  shown = true,
  focusReq = 0,
  quiet = false,
  ensure = false,
  onEnsured,
  onTerminals,
  login = false,
  onLoginStarted,
  run,
  onRunStarted,
  onSend,
}: {
  client: Client;
  status: ConnectionStatus;
  cwd: string;
  onEmpty: () => void;
  newTick?: number;
  /** False while the panel stays mounted but hidden (another pane of its area is selected); showing it again focuses the shell. */
  shown?: boolean;
  /** Bumped when a command wants the shell focused (Toggle terminal on a terminal that shows behind a maximized panel). */
  focusReq?: number;
  /** True from a pane move until the user's next input: a mount or show then leaves the focus where it is (the moved pane's tab). */
  quiet?: boolean;
  /** Start a shell when the folder has none (once the list loaded); a level, so a request made before this mounted is not lost. */
  ensure?: boolean;
  onEnsured?: () => void;
  onTerminals?: (n: number) => void;
  /** A level: start the Claude CLI login terminal once the list loaded (a request made before this mounted is not lost). */
  login?: boolean;
  onLoginStarted?: () => void;
  /** A level: type this command in the active shell and press Enter once the list loaded (a shell starts if there is none). `n` tells equal commands apart. */
  run?: { command: string; n: number };
  onRunStarted?: () => void;
  /** Add to chat (GH-710): the selected output as a prompt block goes to the prompt box. Without it the menus have no such action. */
  onSend?: (text: string) => void;
}) {
  const tr = useT();
  const [terminals, setTerminals] = useState<TerminalInfo[]>([]);
  const [activeId, setActiveId] = useState<string>();
  const [error, setError] = useState<string>();
  const [shownCwd, setShownCwd] = useState(cwd);
  // The list of this cwd has been answered.
  const [loaded, setLoaded] = useState(false);
  if (cwd !== shownCwd) {
    setShownCwd(cwd);
    setLoaded(false);
    setTerminals([]);
    setError(undefined);
  }
  // A tab selected with a click (or a new terminal) focuses its shell; one selected with the arrow keys keeps the focus.
  const focusShell = useRef(!quiet);
  // Bumped by a click on the tab already selected: its shell takes the focus again.
  const [focusTick, setFocusTick] = useState(0);

  const create = async (focus = true, asLogin?: true) => {
    setError(undefined);
    focusShell.current = focus;
    try {
      // The size is fixed by the view's fit right after it attaches.
      const { terminal } = await client.request<TerminalCreateResult>({ type: "terminal.create", cwd, cols: 80, rows: 24, ...(asLogin && { login: true }) });
      setTerminals((ts) => [...ts, terminal]);
      setActiveId(terminal.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const wasShown = useRef(shown);
  useEffect(() => {
    // A move does not hand the focus to the shell: also not a focus still pending from earlier (xterm opens after its font loads).
    if (quiet) focusShell.current = false;
    else if (shown && !wasShown.current) {
      focusShell.current = true;
      setFocusTick((n) => n + 1);
    }
    wasShown.current = shown;
  }, [shown, quiet]);

  const seenFocusReq = useRef(focusReq);
  useEffect(() => {
    if (focusReq === seenFocusReq.current) return;
    seenFocusReq.current = focusReq;
    focusShell.current = true;
    setFocusTick((n) => n + 1);
  }, [focusReq]);

  const seenTick = useRef(newTick);
  useEffect(() => {
    if (newTick === seenTick.current) return;
    seenTick.current = newTick;
    void create();
  }, [newTick]);

  const latest = useRef({ terminals, onEmpty });
  latest.current = { terminals, onEmpty };
  const remove = (id: string) => {
    const ts = latest.current.terminals;
    const i = ts.findIndex((t) => t.id === id);
    if (i < 0) return;
    const rest = ts.filter((t) => t.id !== id);
    latest.current.terminals = rest;
    setTerminals(rest);
    // The left neighbour becomes active, like closing a tab.
    setActiveId((a) => (a === id ? rest[Math.max(0, i - 1)]?.id : a));
    if (!rest.length) latest.current.onEmpty();
  };

  // On open and after every reconnect: the daemon's list is the truth (a daemon restart ends every shell).
  useEffect(() => {
    if (status !== "connected") return;
    let stale = false;
    client.request<TerminalListResult>({ type: "terminal.list", cwd }).then(
      (r) => {
        if (stale) return;
        setTerminals(r.terminals);
        const has = (id?: string) => r.terminals.some((t) => t.id === id);
        setActiveId((a) => (has(a) ? a : has(storage.get(cwd)) ? storage.get(cwd) : r.terminals[0]?.id));
        setLoaded(true);
      },
      (e: Error) => !stale && e.message !== "disconnected" && setError(e.message),
    );
    return () => void (stale = true);
  }, [client, status, cwd]);

  // The first shell of an empty folder: ensure and Run in terminal arrive together and share one create.
  const firstShell = useRef<Promise<void>>(undefined);
  const createFirst = (focus: boolean) => {
    if (firstShell.current) return void (focus && (focusShell.current = true));
    firstShell.current = create(focus).finally(() => (firstShell.current = undefined));
  };
  // The requested first shell takes the focus as the panel would (none when it opened quietly).
  useEffect(() => {
    if (!ensure || !loaded) return;
    if (!terminals.length) createFirst(focusShell.current);
    onEnsured?.();
  }, [ensure, loaded]);
  useEffect(() => {
    if (!login || !loaded) return;
    void create(true, true);
    onLoginStarted?.();
  }, [login, loaded]);
  useEffect(() => {
    if (!run || !loaded) return;
    if (!activeId) return createFirst(true);
    for (const part of inputParts(`${run.command}\r`))
      client.request({ type: "terminal.input", terminalId: activeId, data: part }).catch((e: Error) => e.message !== "disconnected" && setError(e.message));
    onRunStarted?.();
  }, [run, loaded, activeId]);
  useEffect(() => void (loaded && onTerminals?.(terminals.length)), [loaded, terminals.length]);

  // Only an id of the shown folder's list: after a folder switch `activeId` is still the old folder's until the new list loads.
  useEffect(() => void (activeId && terminals.some((t) => t.id === activeId) && storage.set(shownCwd, activeId)), [activeId, terminals, shownCwd]);

  useEffect(() => client.onTerminal((m) => m.type === "terminal.exit" && remove(m.terminalId)), [client]);

  const focusable = terminals.some((t) => t.id === activeId) ? activeId : terminals[0]?.id;
  const onTabKey = (e: KeyboardEvent) => {
    const at = terminals.findIndex((t) => t.id === focusable);
    const n = terminals.length;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (at < 0 || to === undefined || (e.target as HTMLElement).getAttribute("role") !== "tab") return;
    e.preventDefault();
    focusShell.current = false;
    const next = terminals[to % n]!.id;
    setActiveId(next);
    e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[to % n]?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="terminal" data-part="terminal">
      {/* WAI-ARIA tabs like tabs-bar.tsx: one tab in the Tab order; arrows, Home and End select and focus. */}
      {/* OpenCode terminal-panel-v2: tabs bar 52px, tab text 14px/500. */}
      <div className="flex h-13 shrink-0 items-center gap-1 border-b px-2 font-[500] text-[14px]">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label={tr("files.terminal.list")} onKeyDown={onTabKey}>
          {terminals.map((t) => (
            <div
              key={t.id}
              className={`flex h-7 shrink-0 items-center rounded-md max-md:h-11 ${t.id === activeId ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-accent"}`}
            >
              <button
                role="tab"
                aria-selected={t.id === activeId}
                tabIndex={t.id === focusable ? 0 : -1}
                className="h-full cursor-pointer whitespace-nowrap rounded-md pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => ((focusShell.current = true), setActiveId(t.id), setFocusTick((n) => n + 1))}
                data-testid="terminal-tab" data-part="terminal-tab"
              >
                {t.title}
              </button>
              <IconButton
                label={tr("files.terminal.close", { title: t.title })}
                className="size-6 [&_svg]:size-3"
                onClick={() => {
                  remove(t.id);
                  client.request({ type: "terminal.close", terminalId: t.id }).catch(() => {});
                }}
              >
                <XIcon />
              </IconButton>
            </div>
          ))}
        </div>
        <IconButton label={withKey(tr("files.terminal.new"), specOf("terminal.new"))} onClick={() => void create()} testId="terminal-new">
          <PlusIcon />
        </IconButton>
      </div>
      {error && (
        <p role="alert" className="shrink-0 border-b px-3.5 py-1 text-destructive text-xs">
          {error}
        </p>
      )}
      {terminals.map((t) => (
        <TerminalView key={t.id} client={client} status={status} id={t.id} title={t.title} cwd={cwd} onSend={onSend} active={t.id === activeId} focusShell={focusShell} focusTick={focusTick} onInputError={setError} />
      ))}
    </div>
  );
}

/** `onInputError`: the daemon refused input (e.g. input_backlog: the shell does not read), or undefined once it takes input again. */
function TerminalView({
  client,
  status,
  id,
  title,
  cwd,
  onSend,
  active,
  focusShell,
  focusTick,
  onInputError,
}: {
  client: Client;
  status: ConnectionStatus;
  id: string;
  title: string;
  cwd: string;
  onSend?: (text: string) => void;
  active: boolean;
  focusShell: RefObject<boolean>;
  focusTick: number;
  onInputError: (message: string | undefined) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<{ t: Terminal; show: () => void }>(undefined);
  const connected = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  connected.current = status === "connected";
  const dark = useDark();
  const colorTheme = useColorTheme();
  const tr = useT();
  const wrap = useRef<HTMLDivElement>(null);
  // Selection (GH-710): `selSeq` restarts the floating menu's delay on every change, `hasSel` mirrors xterm's, `tick` makes the menu read its anchor again after a scroll.
  const [selSeq, setSelSeq] = useState(0);
  const [hasSel, setHasSel] = useState(false);
  const [, setTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  // xterm's selection when the context menu opened (a right click selects the word under it first).
  const [ctxSel, setCtxSel] = useState(false);
  const live = useRef({ title, cwd, onSend });
  live.current = { title, cwd, onSend };
  const [menuShown, dismissMenu] = useMenuGate(String(selSeq), hasSel && active && !!onSend && !menuOpen);
  const sentFromMenu = useRef(false);
  const canPaste = typeof navigator.clipboard?.readText === "function";

  /** Rect of the cell `pos` (buffer coordinates) in the screen, undefined when its row is not visible. */
  const cellAt = (t: Terminal, pos: { x: number; y: number }) => {
    const screen = box.current?.querySelector(".xterm-screen")?.getBoundingClientRect();
    const r = screen && cellRect({ x: Math.min(pos.x, t.cols - 1), y: pos.y }, screen, t.cols, t.rows, t.buffer.active.viewportY);
    return r && new DOMRect(r.left, r.top, r.width, r.height);
  };
  /** The selection end cell, its row clamped into the visible rows so the menu stays while the end is scrolled out of view. */
  const selectionAnchor = () => {
    const t = term.current?.t;
    const end = t?.getSelectionPosition()?.end;
    return t && end ? cellAt(t, selectionAnchorCell(end, t.cols, t.rows, t.buffer.active.viewportY)) : undefined;
  };
  const send = () => {
    const t = term.current?.t;
    const { title, cwd, onSend } = live.current;
    const snippet = t && terminalSnippet(t.getSelection(), { title, cwd });
    if (snippet) onSend?.(snippet);
  };
  const copy = () => {
    const t = term.current?.t;
    if (t?.hasSelection()) void navigator.clipboard?.writeText(t.getSelection()).catch(() => {});
    t?.focus();
  };
  const paste = () => {
    const t = term.current?.t;
    void navigator.clipboard?.readText().then((text) => t?.paste(text), () => {});
    t?.focus();
  };
  /** The right click stays with an app that tracks the mouse (vim, tmux), and with Shift it is the browser's own menu. */
  const keepRightClick = (e: { shiftKey: boolean }) => e.shiftKey || (term.current?.t.modes.mouseTrackingMode ?? "none") !== "none";

  useEffect(() => {
    // OpenCode terminal.tsx options.
    const t = new Terminal({ cursorBlink: true, cursorStyle: "bar", fontSize: 14, scrollback: 10_000, fontFamily: TERMINAL_FONT });
    const fit = new FitAddon();
    t.loadAddon(fit);
    // Opened once the box is on screen, then fitted to it. Opened in a hidden box (a tab not selected after a reload),
    // xterm measured no cell size and its fit on the first show left the viewport above the newest rows, frozen there.
    // Also not before the icon font is loaded (or 3 s passed): xterm caches the cell and glyph widths it measures at open.
    let fontReady = false;
    let disposed = false;
    const show = () => {
      // A box of 0 size (a split squeezed out): no open, no 2-col fit sent to the shell; the ResizeObserver calls again with the size.
      if (disposed || !fontReady || !box.current?.offsetParent || !box.current.clientWidth || !box.current.clientHeight) return;
      if (!t.element) t.open(box.current);
      fit.fit();
    };
    term.current = { t, show };
    let settled = false;
    void terminalFontSettled().then(() => (settled = true));
    void loadTerminalFont().then(() => {
      fontReady = true;
      show();
      // The focus asked for before the open (a new or clicked tab) did nothing: xterm has no textarea until it is open.
      if (activeRef.current && focusShell.current && t.element) t.focus();
      // The wait ran out before the font did: measure again once it is there (xterm only does when the option changes) and refit.
      if (!settled && !disposed) void terminalFontSettled().then(() => !disposed && late());
    });
    const late = () => {
      if (!t.element) return;
      t.options.fontFamily = `${TERMINAL_FONT}, monospace`;
      t.options.fontFamily = TERMINAL_FONT;
      fit.fit();
    };
    // Typed while offline it would arrive late, out of context: dropped.
    t.onData((data) => {
      if (!connected.current) return;
      for (const part of inputParts(data))
        client.request({ type: "terminal.input", terminalId: id, data: part }).then(
          () => onInputError(undefined),
          (e: Error) => e.message !== "disconnected" && onInputError(e.message),
        );
    });
    t.onResize(({ cols, rows }) => connected.current && client.request({ type: "terminal.resize", terminalId: id, cols, rows }).catch(() => {}));
    t.onSelectionChange(() => (setSelSeq((n) => n + 1), setHasSel(t.hasSelection())));
    t.onScroll(() => setTick((n) => n + 1));
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      // The ContextMenu key opens the menu next to the selection end, else the cursor. Shift+F10 stays the shell's.
      if (e.key === "ContextMenu" && wrap.current) {
        const sel = t.getSelectionPosition()?.end;
        const at = sel ? selectionAnchorCell(sel, t.cols, t.rows, t.buffer.active.viewportY) : { x: t.buffer.active.cursorX, y: t.buffer.active.cursorY + t.buffer.active.baseY };
        const r = cellAt(t, at);
        const host = wrap.current;
        // openContextMenuFromKey places the menu at the bottom-left of its target: a stand-in for the cell.
        const anchor = { getBoundingClientRect: () => r ?? host.getBoundingClientRect(), dispatchEvent: (ev: Event) => host.dispatchEvent(ev) } as HTMLElement;
        openContextMenuFromKey(e as unknown as KeyboardEvent<HTMLElement>, anchor);
        return false;
      }
      // Left to the app's shortcuts (Toggle terminal, tab keys, ...), not a NUL for the shell.
      if (leavesTerminal(e)) return false;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      // Copy: Ctrl+Shift+C, Cmd+C, or Ctrl+C over a selection (without one it is the shell's interrupt).
      if (mod && k === "c" && (e.shiftKey || e.metaKey || t.hasSelection())) {
        // No selection: the clipboard keeps what it has.
        if (t.hasSelection()) void navigator.clipboard?.writeText(t.getSelection()).catch(() => {});
        return false;
      }
      // Paste: the browser's paste event, which xterm turns into input (bracketed paste when the shell asks).
      return !(mod && k === "v");
    });
    const off = client.onTerminal((m) => m.terminalId === id && m.type === "terminal.output" && t.write(m.data));
    const ro = new ResizeObserver(show);
    ro.observe(box.current!);
    return () => {
      disposed = true;
      ro.disconnect();
      off();
      client.request({ type: "terminal.detach", terminalId: id }).catch(() => {});
      t.dispose();
      term.current = undefined;
    };
  }, [client, id]);

  // Attach on mount and after every reconnect: the reply precedes the live output on the socket.
  useEffect(() => {
    if (status !== "connected") return;
    client.request<TerminalAttachResult>({ type: "terminal.attach", terminalId: id }).then(
      ({ buffer }) => {
        const v = term.current;
        if (!v) return;
        v.t.reset();
        if (buffer) v.t.write(buffer);
        // The daemon's size may be another browser's: send this view's.
        v.show();
        // Not opened (a 0-size box): xterm's default size is nobody's; the first fit sends the size.
        if (v.t.element) client.request({ type: "terminal.resize", terminalId: id, cols: v.t.cols, rows: v.t.rows }).catch(() => {});
      },
      () => {}, // gone (terminal.exit) or disconnected (attached again on reconnect)
    );
  }, [client, status, id]);

  useEffect(() => {
    const v = term.current;
    if (!active || !v) return;
    v.show();
    if (focusShell.current) v.t.focus();
  }, [active, focusTick]);

  useEffect(() => {
    // OpenCode: selection = foreground at 25% (dark) / 20% (light); ANSI colors from the colour theme's palette (themes.ts).
    if (term.current) term.current.t.options.theme = terminalTheme(colorTheme, dark ? "dark" : "light");
  }, [dark, colorTheme]);

  // FitAddon sizes xterm from its parent's width, padding included: the padding goes on a wrapper, not on the box.
  // letter-spacing 0: xterm's DOM renderer adds the gap between its canvas and DOM measure of "W" (0.056px on Linux
  // Chromium), which pushed a 51-column row 3px past its clip and cut the last glyph; the glyphs' own advance is the cell width.
  const view = (
    <div className={`min-h-0 flex-1 px-3.5 py-2 ${active ? "" : "hidden"}`} data-testid="terminal-view" ref={wrap} onContextMenuCapture={(e) => keepRightClick(e) && e.stopPropagation()}>
      <div ref={box} className="size-full [&_.xterm-rows]:[letter-spacing:0]!" />
    </div>
  );
  return (
    <>
      <ContextMenu.Root
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (open) return setCtxSel(!!term.current?.t.hasSelection());
          // Closed (an item, Escape, a click elsewhere): the shell takes the focus back, except after Add to chat (the prompt box has it).
          if (!sentFromMenu.current) requestAnimationFrame(() => term.current?.t.focus());
          sentFromMenu.current = false;
        }}
      >
        <ContextMenu.Trigger render={view} />
        <ContextMenu.Portal>
          <ContextMenu.Positioner className="z-50">
            <ContextMenu.Popup className={POPUP} aria-label={tr("files.terminal.menu")} data-testid="terminal-menu" finalFocus={false}>
              <ContextMenu.Item className={ITEM} disabled={!ctxSel} data-testid="terminal-menu-copy" onClick={copy}>
                {tr("files.terminal.copy")}
              </ContextMenu.Item>
              <ContextMenu.Item className={ITEM} disabled={!canPaste} title={canPaste ? undefined : tr("files.terminal.pasteUnavailable")} data-testid="terminal-menu-paste" onClick={paste}>
                {tr("files.terminal.paste")}
              </ContextMenu.Item>
              {onSend && (
                <>
                  <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />
                  <ContextMenu.Item
                    className={ITEM}
                    disabled={!ctxSel}
                    title={ctxSel ? undefined : tr("files.terminal.needsSelection")}
                    data-testid="terminal-menu-add"
                    onClick={() => ((sentFromMenu.current = true), send())}
                  >
                    {tr("common.selection.addToChat")}
                  </ContextMenu.Item>
                </>
              )}
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      {menuShown && (
        <SelectionMenu
          testId="terminal-selection"
          source={() => box.current}
          onDismiss={dismissMenu}
          anchor={selectionAnchor}
          keepOnPointerDown={(el) => !!box.current?.contains(el) && onScrollbar(el)}
          actions={[{ id: "add", label: tr("common.selection.addToChat"), icon: <MessageSquarePlusIcon />, onSelect: send }]}
        />
      )}
    </>
  );
}

/** xterm's own scrollbar: dragging it scrolls, the selection stays, so the menu stays (GH-762). */
const onScrollbar = (el: Element) => !!el.closest(".xterm .scrollbar");

/** 3 UTF-8 bytes at most per UTF-16 unit, so a part of this many units stays within MAX_TERMINAL_INPUT_BYTES. */
const PART = Math.floor(MAX_TERMINAL_INPUT_BYTES / 3);

/** A big paste in parts the daemon accepts; a part does not end inside a surrogate pair. */
export function inputParts(data: string): string[] {
  const parts: string[] = [];
  for (let i = 0; i < data.length; ) {
    let end = Math.min(i + PART, data.length);
    if (end < data.length && /[\uD800-\uDBFF]/.test(data[end - 1]!)) end--;
    parts.push(data.slice(i, end));
    i = end;
  }
  return parts;
}
