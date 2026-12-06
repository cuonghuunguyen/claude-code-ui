<script lang="ts">
  // The terminal panels (App.tsx 3908-3973, 4805-4807): the dock's (one) and each terminal tab's, built the same way, each portaled into its host.
  // GH-397: one position for the dock terminal and the tab it moved into (`hosts.terminal`), so a move never remounts it.
  import { areaOf } from "@web/layout.ts";
  import { ownerOf } from "@web/pane-ref.ts";
  import { useApp } from "./app-context.ts";
  import { sticky } from "./runes.svelte.ts";
  import TerminalSection from "./shell-terminal-section.svelte";

  type TermProps = { run?: { command: string; n: number }; onRunStarted?: () => void; login?: boolean; onLoginStarted?: () => void; shown: boolean; quiet: boolean; ensure: boolean; onEnsured: () => void; newTick: number; focusReq: number; onEmpty: () => void; onTerminals?: (n: number) => void; onSend?: (text: string) => void };
  const app = useApp();
  const pn = app.panels;
  const tm = app.term;
  const client = $derived(app.conn.client);

  const dockProps = (cwd: string): TermProps => ({
    login: tm.loginAsk,
    onLoginStarted: () => (tm.loginAsk = false),
    run: tm.runAsk,
    onRunStarted: () => (tm.runAsk = undefined),
    ensure: tm.spawnFor === cwd,
    onEnsured: () => (tm.spawnFor = undefined),
    onTerminals: (n) => void (tm.hasShells[cwd] === n > 0 || (tm.hasShells = { ...tm.hasShells, [cwd]: n > 0 })),
    onEmpty: () => {
      // Not wanted any more: its folder shows no terminal until the next active open.
      if (tm.termWanted.has(cwd)) tm.termWanted = new Set([...tm.termWanted].filter((c) => c !== cwd));
      tm.hasShells = { ...tm.hasShells, [cwd]: false };
      if (!app.ws.lg) return pn.setPane("session");
      // The last terminal closed: the area hides, or shows its other pane.
      const a = tm.termDock;
      const rest = pn.areaPanes(a).filter((p) => p !== "terminal");
      if (rest.length) pn.setPane(rest[0]!);
      else pn.openArea(a, false);
    },
    // Add to chat (GH-710): into the shown session's prompt box, like the file editor's.
    onSend: (text) => ((app.send.insert = text), pn.setPane("session")),
    newTick: tm.terminalTick,
    shown: pn.shows("terminal"),
    focusReq: tm.termFocusReq,
    quiet: tm.moving || tm.termMoveShow,
  });
  const tabProps = (ref: string): TermProps => {
    const carry = ref === tm.carryRef;
    return {
      shown: ref === app.ws.activeId && (app.ws.lg || pn.pane === "session"),
      quiet: tm.termLoud !== ref,
      login: tm.loginAsk && carry,
      onLoginStarted: () => (tm.loginAsk = false),
      run: ref === app.ws.activeId ? tm.runAsk : undefined,
      onRunStarted: () => (tm.runAsk = undefined),
      ensure: tm.termSpawn === ref,
      onEnsured: () => (tm.termSpawn = undefined),
      newTick: carry ? tm.terminalTick : (tm.termReq[ref]?.add ?? 0),
      focusReq: carry ? tm.termFocusReq : (tm.termReq[ref]?.focus ?? 0),
      onEmpty: () => void app.ws.close(ref),
      onSend: (text) => (app.ws.open(ownerOf(ref)), (app.send.insert = text)),
    };
  };
  // The one instance of the dock host: the carried tab's terminal (home = main), else the dock's.
  const primary = $derived.by(() => {
    if (tm.termHome === "main") {
      const ref = tm.carryRef;
      const cwd = ref ? app.ws.cwdOfOwner(ownerOf(ref)) : undefined;
      return ref && cwd ? { cwd, p: tabProps(ref), dock: "main" } : undefined;
    }
    const tgt = pn.panelTarget;
    return tm.termMounted && tgt ? { cwd: tgt.cwd, p: dockProps(tgt.cwd), dock: String(app.ws.lg ? areaOf(pn.layout, "terminal") : "side") } : undefined;
  });
  const lastPrimary = sticky(() => primary);
  const others = $derived(tm.termTabs.filter((r) => r !== tm.carryRef));
</script>

{#if primary && client}
  <!-- The props are read while the block leaves, after `primary` went undefined: they read the last one. -->
  <TerminalSection host={pn.hosts.terminal} {client} status={app.conn.status} cwd={lastPrimary.current!.cwd} p={lastPrimary.current!.p} dock={lastPrimary.current!.dock} />
{/if}
{#each others as r (r)}
  {@const cwd = app.ws.cwdOfOwner(ownerOf(r))}
  {#if cwd && client}
    <TerminalSection host={app.term.hostOf(r)} {client} status={app.conn.status} {cwd} p={tabProps(r)} dock="main" />
  {/if}
{/each}
