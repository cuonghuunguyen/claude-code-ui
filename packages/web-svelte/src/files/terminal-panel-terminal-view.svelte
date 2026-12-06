<script lang="ts">
  import "@xterm/xterm/css/xterm.css";
  import "@web/terminal-font.css";
  import MessageSquarePlusIcon from "@lucide/svelte/icons/message-square-plus";
  import { FitAddon } from "@xterm/addon-fit";
  import { Terminal } from "@xterm/xterm";
  import { untrack } from "svelte";
  import type { TerminalAttachResult } from "@claude-ui/protocol";
  import type { ConnectionStatus } from "@web/client.ts";
  import { leavesTerminal } from "@web/keymap.ts";
  import { ITEM, POPUP } from "@web/session-action.ts";
  import { openContextMenuFromKey } from "@web/tab-menu.ts";
  import { TERMINAL_FONT, loadTerminalFont, terminalFontSettled } from "@web/terminal-font.ts";
  import { inputParts } from "@web/terminal-panel-model.ts";
  import { cellRect, selectionAnchorCell, terminalSnippet } from "@web/terminal-snippet.ts";
  import { terminalTheme } from "@web/themes.ts";
  import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import { colorTheme, dark } from "@/lib/runes/theme.svelte";
  import SelectionMenu from "@/transcript/selection-menu.svelte";
  import { menuGate } from "@/transcript/selection-menu.svelte.ts";
  import type { Client } from "./terminal-panel.types.ts";

  /** `onInputError`: the daemon refused input (e.g. input_backlog: the shell does not read), or undefined once it takes input again. */
  interface Props {
    client: Client;
    status: ConnectionStatus;
    id: string;
    title: string;
    cwd: string;
    onSend?: (text: string) => void;
    active: boolean;
    focusShell: { current: boolean };
    focusTick: number;
    onInputError: (message: string | undefined) => void;
  }
  let { client, status, id, title, cwd, onSend, active, focusShell, focusTick, onInputError }: Props = $props();

  let box = $state.raw<HTMLDivElement>();
  let wrap = $state.raw<HTMLDivElement>();
  let term = $state.raw<{ t: Terminal; show: () => void }>();
  const isDark = dark();
  const theme = colorTheme();
  // Selection (GH-710): `selSeq` restarts the floating menu's delay on every change, `hasSel` mirrors xterm's, `tick` makes the menu read its anchor again after a scroll.
  let selSeq = $state(0);
  let hasSel = $state(false);
  let tick = $state(0);
  let menuOpen = $state(false);
  // xterm's selection when the context menu opened (a right click selects the word under it first).
  let ctxSel = $state(false);
  const gate = menuGate(
    () => String(selSeq),
    () => hasSel && active && !!onSend && !menuOpen,
  );
  let sentFromMenu = false;
  const canPaste = typeof navigator.clipboard?.readText === "function";

  /** Rect of the cell `pos` (buffer coordinates) in the screen, undefined when its row is not visible. */
  const cellAt = (tm: Terminal, pos: { x: number; y: number }) => {
    const screen = box?.querySelector(".xterm-screen")?.getBoundingClientRect();
    const r = screen && cellRect({ x: Math.min(pos.x, tm.cols - 1), y: pos.y }, screen, tm.cols, tm.rows, tm.buffer.active.viewportY);
    return r && new DOMRect(r.left, r.top, r.width, r.height);
  };
  /** The selection end cell, its row clamped into the visible rows so the menu stays while the end is scrolled out of view. */
  const selectionAnchor = () => {
    const tm = term?.t;
    const end = tm?.getSelectionPosition()?.end;
    return tm && end ? cellAt(tm, selectionAnchorCell(end, tm.cols, tm.rows, tm.buffer.active.viewportY)) : undefined;
  };
  /** Reads `tick` and `seq` so a scroll or a selection change makes the menu read its anchor again. */
  const anchored = (_tick: number, _seq: number) => selectionAnchor();
  const send = () => {
    const tm = term?.t;
    const snippet = tm && terminalSnippet(tm.getSelection(), { title, cwd });
    if (snippet) onSend?.(snippet);
  };
  const copy = () => {
    const tm = term?.t;
    if (tm?.hasSelection()) void navigator.clipboard?.writeText(tm.getSelection()).catch(() => {});
    tm?.focus();
  };
  const paste = () => {
    const tm = term?.t;
    void navigator.clipboard?.readText().then((text) => tm?.paste(text), () => {});
    tm?.focus();
  };
  /** The right click stays with an app that tracks the mouse (vim, tmux), and with Shift it is the browser's own menu. */
  const keepRightClick = (e: { shiftKey: boolean }) => e.shiftKey || (term?.t.modes.mouseTrackingMode ?? "none") !== "none";
  /** xterm's own scrollbar: dragging it scrolls, the selection stays, so the menu stays (GH-762). */
  const onScrollbar = (el: Element) => !!el.closest(".xterm .scrollbar");

  // Values of their own: `id` is the keyed row's field and `client` the shell's expression, which notify when the list is read again even if the value is the same (a reconnect must not open a new xterm).
  const idKey = $derived(id);
  const clientKey = $derived(client);
  $effect(() => {
    const el = box;
    clientKey;
    idKey;
    if (!el) return;
    return untrack(() => {
      // OpenCode terminal.tsx options.
      const tm = new Terminal({ cursorBlink: true, cursorStyle: "bar", fontSize: 14, scrollback: 10_000, fontFamily: TERMINAL_FONT });
      const fit = new FitAddon();
      tm.loadAddon(fit);
      // Opened once the box is on screen, then fitted to it. Opened in a hidden box (a tab not selected after a reload),
      // xterm measured no cell size and its fit on the first show left the viewport above the newest rows, frozen there.
      // Also not before the icon font is loaded (or 3 s passed): xterm caches the cell and glyph widths it measures at open.
      let fontReady = false;
      let disposed = false;
      const show = () => {
        // A box of 0 size (a split squeezed out): no open, no 2-col fit sent to the shell; the ResizeObserver calls again with the size.
        if (disposed || !fontReady || !el.offsetParent || !el.clientWidth || !el.clientHeight) return;
        if (!tm.element) tm.open(el);
        fit.fit();
      };
      term = { t: tm, show };
      let settled = false;
      void terminalFontSettled().then(() => (settled = true));
      void loadTerminalFont().then(() => {
        fontReady = true;
        show();
        // The focus asked for before the open (a new or clicked tab) did nothing: xterm has no textarea until it is open.
        if (active && focusShell.current && tm.element) tm.focus();
        // The wait ran out before the font did: measure again once it is there (xterm only does when the option changes) and refit.
        if (!settled && !disposed) void terminalFontSettled().then(() => !disposed && late());
      });
      const late = () => {
        if (!tm.element) return;
        tm.options.fontFamily = `${TERMINAL_FONT}, monospace`;
        tm.options.fontFamily = TERMINAL_FONT;
        fit.fit();
      };
      // Typed while offline it would arrive late, out of context: dropped.
      tm.onData((data) => {
        if (status !== "connected") return;
        for (const part of inputParts(data))
          client.request({ type: "terminal.input", terminalId: id, data: part }).then(
            () => onInputError(undefined),
            (e: Error) => e.message !== "disconnected" && onInputError(e.message),
          );
      });
      tm.onResize(({ cols, rows }) => status === "connected" && client.request({ type: "terminal.resize", terminalId: id, cols, rows }).catch(() => {}));
      tm.onSelectionChange(() => ((selSeq += 1), (hasSel = tm.hasSelection())));
      tm.onScroll(() => (tick += 1));
      tm.attachCustomKeyEventHandler((e) => {
        if (e.type !== "keydown") return true;
        // The ContextMenu key opens the menu next to the selection end, else the cursor. Shift+F10 stays the shell's.
        if (e.key === "ContextMenu" && wrap) {
          const sel = tm.getSelectionPosition()?.end;
          const at = sel ? selectionAnchorCell(sel, tm.cols, tm.rows, tm.buffer.active.viewportY) : { x: tm.buffer.active.cursorX, y: tm.buffer.active.cursorY + tm.buffer.active.baseY };
          const r = cellAt(tm, at);
          const host = wrap;
          // openContextMenuFromKey places the menu at the bottom-left of its target: a stand-in for the cell.
          const anchor = { getBoundingClientRect: () => r ?? host.getBoundingClientRect(), dispatchEvent: (ev: Event) => host.dispatchEvent(ev) } as HTMLElement;
          openContextMenuFromKey(e as never, anchor);
          return false;
        }
        // Left to the app's shortcuts (Toggle terminal, tab keys, ...), not a NUL for the shell.
        if (leavesTerminal(e)) return false;
        const mod = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        // Copy: Ctrl+Shift+C, Cmd+C, or Ctrl+C over a selection (without one it is the shell's interrupt).
        if (mod && k === "c" && (e.shiftKey || e.metaKey || tm.hasSelection())) {
          // No selection: the clipboard keeps what it has.
          if (tm.hasSelection()) void navigator.clipboard?.writeText(tm.getSelection()).catch(() => {});
          return false;
        }
        // Paste: the browser's paste event, which xterm turns into input (bracketed paste when the shell asks).
        return !(mod && k === "v");
      });
      const off = client.onTerminal((m) => m.terminalId === id && m.type === "terminal.output" && tm.write(m.data));
      const ro = new ResizeObserver(show);
      ro.observe(el);
      return () => {
        disposed = true;
        ro.disconnect();
        off();
        client.request({ type: "terminal.detach", terminalId: id }).catch(() => {});
        tm.dispose();
        term = undefined;
      };
    });
  });

  // Attach on mount and after every reconnect: the reply precedes the live output on the socket.
  // A new xterm (or a status change) attaches again while an older reply is pending: only the newest reply replays, an older one would write after the reset and double the output.
  let attachSeq = 0;
  $effect(() => {
    const s = status;
    const v0 = term;
    if (s !== "connected" || !v0) return;
    const seq = ++attachSeq;
    untrack(() =>
      client.request<TerminalAttachResult>({ type: "terminal.attach", terminalId: id }).then(
        ({ buffer }) => {
          const v = term;
          if (!v || seq !== attachSeq) return;
          v.t.reset();
          if (buffer) v.t.write(buffer);
          // The daemon's size may be another browser's: send this view's.
          v.show();
          // Not opened (a 0-size box): xterm's default size is nobody's; the first fit sends the size.
          if (v.t.element) client.request({ type: "terminal.resize", terminalId: id, cols: v.t.cols, rows: v.t.rows }).catch(() => {});
        },
        () => {}, // gone (terminal.exit) or disconnected (attached again on reconnect)
      ),
    );
  });

  $effect(() => {
    const a = active;
    focusTick;
    const v = term;
    if (!a || !v) return;
    untrack(() => {
      v.show();
      if (focusShell.current) v.t.focus();
    });
  });

  $effect(() => {
    // OpenCode: selection = foreground at 25% (dark) / 20% (light); ANSI colors from the colour theme's palette (themes.ts).
    const d = isDark.current;
    const ct = theme.current;
    const v = term;
    if (v) v.t.options.theme = terminalTheme(ct, d ? "dark" : "light");
  });
</script>

{#snippet addIcon()}<MessageSquarePlusIcon />{/snippet}

<ContextMenu
  onOpenChange={(open) => {
    menuOpen = open;
    if (open) return void (ctxSel = !!term?.t.hasSelection());
    // Closed (an item, Escape, a click elsewhere): the shell takes the focus back, except after Add to chat (the prompt box has it).
    if (!sentFromMenu) requestAnimationFrame(() => term?.t.focus());
    sentFromMenu = false;
  }}
>
  <!-- FitAddon sizes xterm from its parent's width, padding included: the padding goes on a wrapper, not on the box.
       letter-spacing 0: xterm's DOM renderer adds the gap between its canvas and DOM measure of "W" (0.056px on Linux
       Chromium), which pushed a 51-column row 3px past its clip and cut the last glyph; the glyphs' own advance is the cell width. -->
  <ContextMenuTrigger>
    {#snippet child({ props })}
      <div {...props} class="min-h-0 flex-1 px-3.5 py-2 {active ? '' : 'hidden'}" data-testid="terminal-view" bind:this={wrap} oncontextmenucapture={(e) => keepRightClick(e) && e.stopPropagation()}>
        <div bind:this={box} class="size-full [&_.xterm-rows]:[letter-spacing:0]!"></div>
      </div>
    {/snippet}
  </ContextMenuTrigger>
  <ContextMenuContent positionerClass="z-50" side="right" align="start" sideOffset={2} alignOffset={-5} collisionPadding={5} class={POPUP} aria-label={t("files.terminal.menu")} data-testid="terminal-menu" finalFocus={false}>
    <ContextMenuItem class={ITEM} disabled={!ctxSel} data-testid="terminal-menu-copy" onclick={copy}>{t("files.terminal.copy")}</ContextMenuItem>
    <ContextMenuItem class={ITEM} disabled={!canPaste} title={canPaste ? undefined : t("files.terminal.pasteUnavailable")} data-testid="terminal-menu-paste" onclick={paste}>{t("files.terminal.paste")}</ContextMenuItem>
    {#if onSend}
      <ContextMenuSeparator class="-mx-1 my-1 h-px bg-border" />
      <ContextMenuItem class={ITEM} disabled={!ctxSel} title={ctxSel ? undefined : t("files.terminal.needsSelection")} data-testid="terminal-menu-add" onclick={() => ((sentFromMenu = true), send())}>
        {t("common.selection.addToChat")}
      </ContextMenuItem>
    {/if}
  </ContextMenuContent>
</ContextMenu>
{#if gate.shown}
  <SelectionMenu
    testId="terminal-selection"
    source={() => box ?? null}
    onDismiss={gate.dismiss}
    anchor={() => anchored(tick, selSeq)}
    keepOnPointerDown={(el) => !!box?.contains(el) && onScrollbar(el)}
    actions={[{ id: "add", label: t("common.selection.addToChat"), icon: addIcon, onSelect: send }]}
  />
{/if}
