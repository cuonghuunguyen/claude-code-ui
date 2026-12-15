<script lang="ts">
  // The `overlays` part 2 (App.tsx 4911-4960): quick open, find in files (lazy, React `lazy` with fallback null) and the command palette.
  import { mentionPath } from "@web/mentions.ts";
  import { isDirty } from "@web/files.ts";
  import { joinPath } from "@web/paths.ts";
  import CommandPalette from "@/composer/palette.svelte";
  import QuickOpen from "@/composer/quick-open.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const cmds = app.cmds;
  const shown = $derived(app.ws.shown);
  const owner = $derived(cmds.quickOpenOwner);
</script>

{#if cmds.quickOpen && shown}
  <QuickOpen
    connected={app.conn.status === "connected"}
    onSearch={app.send.search(owner?.cwd ?? shown.cwd)}
    initialQuery={cmds.quickOpenQuery}
    onOpen={(p) => (cmds.hideQuickOpen(false), owner ? app.panels.expandFile(joinPath(owner.cwd, p), undefined, undefined, owner) : app.panels.openInPanel(p))}
    onOpenTab={(p) => (cmds.hideQuickOpen(false), app.paneTab.openFileTab(joinPath(owner?.cwd ?? shown.cwd, p)))}
    onMention={(p) => {
      cmds.hideQuickOpen(false);
      app.send.insert = mentionPath(p);
      app.panels.showSession();
    }}
    onClose={() => cmds.hideQuickOpen(true)}
  />
{/if}
{#if cmds.findOpen && shown}
  {#await import("@/files/find-in-files.svelte") then m}
    {@const FindInFiles = m.default}
    <FindInFiles
      connected={app.conn.status === "connected"}
      initialQuery={cmds.findQuery}
      initialReplace={cmds.findReplace || undefined}
      onSearch={cmds.grep(shown.cwd)}
      onReplace={cmds.replaceFiles(shown.cwd)}
      onUndo={cmds.undoReplace(shown.cwd)}
      isUnsaved={(rel) => {
        const tab = app.panels.editors.get().tabs[joinPath(shown.cwd, rel)];
        return !!tab && isDirty(tab);
      }}
      onOpen={(p, line) => (cmds.hideFind(false), app.panels.openInPanel(p, line))}
      onClose={() => cmds.hideFind(true)}
    />
  {/await}
{/if}
{#if cmds.palette}
  <CommandPalette
    items={cmds.commands}
    start={cmds.palette.start}
    files={shown && { search: app.send.search(shown.cwd), open: (p) => app.panels.openInPanel(p) }}
    messages={{
      cwd: app.send.project,
      search: (query, cwd, onResult) => (app.conn.status === "connected" ? app.conn.client!.search({ type: "sessions.search", query, ...(cwd && { cwd }) }, onResult) : Promise.reject(new Error(`the daemon is ${app.conn.status}`))),
      open: (sessionId, hit, query) => {
        app.ws.open(sessionId);
        app.send.revealHit = { sessionId, hit, query };
        app.panels.showSession();
      },
    }}
    more={app.send.project ? cmds.mcpRows : undefined}
    onClose={() => {
      cmds.palette = undefined;
      // Before the chosen command runs, so a dialog it opens (quick open) returns focus here too.
      if (cmds.paletteOpener instanceof HTMLElement) cmds.paletteOpener.focus();
    }}
  />
{/if}
