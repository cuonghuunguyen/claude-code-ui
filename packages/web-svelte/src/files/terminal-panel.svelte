<script lang="ts">
  // Terminal panel (OpenCode terminal-panel-v2): tabs "Terminal N" + "+", one xterm per terminal. The PTYs live in the daemon
  // (terminals.ts), so a reconnect re-attaches and redraws from the daemon's scrollback.
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import { untrack } from "svelte";
  import type { TerminalCreateResult, TerminalInfo, TerminalListResult } from "@claude-ui/protocol";
  import type { ConnectionStatus } from "@web/client.ts";
  import { withKey } from "@web/shortcuts.ts";
  import { inputParts, storage } from "@web/terminal-panel-model.ts";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import TerminalView from "./terminal-panel-terminal-view.svelte";
  import type { Client } from "./terminal-panel.types.ts";

  /**
   * Shows the folder's running shells. It starts one only while `ensure` is set (an active open: Toggle terminal, New terminal,
   * a click on the Terminal pane tab; GH-430) and the list has loaded empty; a page load, a tab or project switch (`cwd`) or a
   * reconnect to an empty list starts none. `onEnsured`: the request is settled (a shell exists or was started).
   * `onTerminals`: the number of shells changed after the list loaded. `onEmpty`: the last terminal was closed or its shell exited.
   */
  interface Props {
    client: Client;
    status: ConnectionStatus;
    cwd: string;
    onEmpty: () => void;
    /** Bumped by the New terminal shortcut; each bump adds a terminal. */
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
  }
  let { client: clientProp, status: statusProp, cwd: cwdProp, onEmpty, newTick = 0, shown = true, focusReq = 0, quiet = false, ensure = false, onEnsured, onTerminals, login = false, onLoginStarted, run, onRunStarted, onSend }: Props = $props();

  // A prop read through a spread (`{...p}` of the shell) tracks everything the spread reads: these deriveds notify only when the value changes (else every notice would list the shells again and re-attach every terminal).
  const client = $derived(clientProp);
  const status = $derived(statusProp);
  const cwd = $derived(cwdProp);

  const specOf = keymap();
  let terminals = $state.raw<TerminalInfo[]>([]);
  let activeId = $state<string>();
  let error = $state<string>();
  let shownCwd = $state(untrack(() => cwd));
  // The list of this cwd has been answered.
  let loaded = $state(false);
  $effect.pre(() => {
    const c = cwd;
    untrack(() => {
      if (c === shownCwd) return;
      shownCwd = c;
      loaded = false;
      terminals = [];
      error = undefined;
    });
  });
  // A tab selected with a click (or a new terminal) focuses its shell; one selected with the arrow keys keeps the focus.
  const focusShell = { current: untrack(() => !quiet) };
  // Bumped by a click on the tab already selected: its shell takes the focus again.
  let focusTick = $state(0);

  const create = async (focus = true, asLogin?: true) => {
    error = undefined;
    focusShell.current = focus;
    try {
      // The size is fixed by the view's fit right after it attaches.
      const { terminal } = await client.request<TerminalCreateResult>({ type: "terminal.create", cwd, cols: 80, rows: 24, ...(asLogin && { login: true }) });
      terminals = [...terminals, terminal];
      activeId = terminal.id;
    } catch (e) {
      error = (e as Error).message;
    }
  };

  let wasShown = untrack(() => shown);
  $effect(() => {
    const s = shown;
    const q = quiet;
    untrack(() => {
      // A move does not hand the focus to the shell: also not a focus still pending from earlier (xterm opens after its font loads).
      if (q) focusShell.current = false;
      else if (s && !wasShown) {
        focusShell.current = true;
        focusTick++;
      }
      wasShown = s;
    });
  });

  let seenFocusReq = untrack(() => focusReq);
  $effect(() => {
    const f = focusReq;
    untrack(() => {
      if (f === seenFocusReq) return;
      seenFocusReq = f;
      focusShell.current = true;
      focusTick++;
    });
  });

  let seenTick = untrack(() => newTick);
  $effect(() => {
    const n = newTick;
    untrack(() => {
      if (n === seenTick) return;
      seenTick = n;
      void create();
    });
  });

  const remove = (id: string) => {
    const ts = terminals;
    const i = ts.findIndex((x) => x.id === id);
    if (i < 0) return;
    const rest = ts.filter((x) => x.id !== id);
    terminals = rest;
    // The left neighbour becomes active, like closing a tab.
    if (activeId === id) activeId = rest[Math.max(0, i - 1)]?.id;
    if (!rest.length) onEmpty();
  };

  // On open and after every reconnect: the daemon's list is the truth (a daemon restart ends every shell).
  $effect(() => {
    const c = client;
    const s = status;
    const dir = cwd;
    if (s !== "connected") return;
    let stale = false;
    untrack(() =>
      c.request<TerminalListResult>({ type: "terminal.list", cwd: dir }).then(
        (r) => {
          if (stale) return;
          terminals = r.terminals;
          const has = (id?: string) => r.terminals.some((x) => x.id === id);
          activeId = has(activeId) ? activeId : has(storage.get(dir)) ? storage.get(dir) : r.terminals[0]?.id;
          loaded = true;
        },
        (e: Error) => !stale && e.message !== "disconnected" && (error = e.message),
      ),
    );
    return () => void (stale = true);
  });

  // The first shell of an empty folder: ensure and Run in terminal arrive together and share one create.
  let firstShell: Promise<void> | undefined;
  const createFirst = (focus: boolean) => {
    if (firstShell) return void (focus && (focusShell.current = true));
    firstShell = create(focus).finally(() => (firstShell = undefined));
  };
  // The requested first shell takes the focus as the panel would (none when it opened quietly).
  $effect(() => {
    const e = ensure;
    const l = loaded;
    if (!e || !l) return;
    untrack(() => {
      if (!terminals.length) createFirst(focusShell.current);
      onEnsured?.();
    });
  });
  $effect(() => {
    const g = login;
    const l = loaded;
    if (!g || !l) return;
    untrack(() => {
      void create(true, true);
      onLoginStarted?.();
    });
  });
  $effect(() => {
    const r = run;
    const l = loaded;
    const id = activeId;
    if (!r || !l) return;
    untrack(() => {
      if (!id) return createFirst(true);
      for (const part of inputParts(`${r.command}\r`)) client.request({ type: "terminal.input", terminalId: id, data: part }).catch((e: Error) => e.message !== "disconnected" && (error = e.message));
      onRunStarted?.();
    });
  });
  $effect(() => {
    const l = loaded;
    const n = terminals.length;
    untrack(() => void (l && onTerminals?.(n)));
  });

  // Only an id of the shown folder's list: after a folder switch `activeId` is still the old folder's until the new list loads.
  $effect(() => {
    const id = activeId;
    const ts = terminals;
    const dir = shownCwd;
    if (id && ts.some((x) => x.id === id)) storage.set(dir, id);
  });

  $effect(() => {
    const c = client;
    return c.onTerminal((m) => {
      if (m.type === "terminal.exit") untrack(() => remove(m.terminalId));
      // An agent's terminal_open (GH-1328): listed like one the user opened; the selection and the focus stay where they are.
      else if (m.type === "terminal.opened")
        untrack(() => {
          if (m.cwd !== shownCwd || !loaded || terminals.some((x) => x.id === m.terminal.id)) return;
          terminals = [...terminals, m.terminal];
          activeId ??= m.terminal.id;
        });
    });
  });

  const focusable = $derived(terminals.some((x) => x.id === activeId) ? activeId : terminals[0]?.id);
  const onTabKey = (e: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const at = terminals.findIndex((x) => x.id === focusable);
    const n = terminals.length;
    const to = ({ ArrowRight: at + 1, ArrowLeft: at - 1 + n, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
    if (at < 0 || to === undefined || (e.target as HTMLElement).getAttribute("role") !== "tab") return;
    e.preventDefault();
    focusShell.current = false;
    const next = terminals[to % n]!.id;
    activeId = next;
    e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[to % n]?.focus();
  };
</script>

<div class="flex min-h-0 flex-1 flex-col" data-testid="terminal" data-part="terminal">
  <!-- WAI-ARIA tabs like tabs-bar: one tab in the Tab order; arrows, Home and End select and focus. -->
  <!-- OpenCode terminal-panel-v2: tabs bar 52px, tab text 14px/500. -->
  <div class="flex h-13 shrink-0 items-center gap-1 border-b px-2 font-[500] text-[14px]">
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div class="flex min-w-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label={t("files.terminal.list")} onkeydown={onTabKey}>
      {#each terminals as tab (tab.id)}
        <div class="flex h-7 shrink-0 items-center rounded-md max-md:h-11 {tab.id === activeId ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-accent'}">
          <button
            role="tab"
            aria-selected={tab.id === activeId}
            tabindex={tab.id === focusable ? 0 : -1}
            class="h-full cursor-pointer whitespace-nowrap rounded-md pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onclick={() => ((focusShell.current = true), (activeId = tab.id), focusTick++)}
            data-testid="terminal-tab"
            data-part="terminal-tab">{tab.title}</button
          >
          <IconButton
            label={t("files.terminal.close", { title: tab.title })}
            class="size-6 [&_svg]:size-3"
            onClick={() => {
              remove(tab.id);
              client.request({ type: "terminal.close", terminalId: tab.id }).catch(() => {});
            }}
          >
            <XIcon />
          </IconButton>
        </div>
      {/each}
    </div>
    <IconButton label={withKey(t("files.terminal.new"), specOf("terminal.new"))} onClick={() => void create()} testId="terminal-new">
      <PlusIcon />
    </IconButton>
  </div>
  {#if error}
    <p role="alert" class="shrink-0 border-b px-3.5 py-1 text-destructive text-xs">{error}</p>
  {/if}
  {#each terminals as tab (tab.id)}
    <TerminalView {client} {status} id={tab.id} title={tab.title} {cwd} {onSend} active={tab.id === activeId} {focusShell} {focusTick} onInputError={(m) => (error = m)} />
  {/each}
</div>
