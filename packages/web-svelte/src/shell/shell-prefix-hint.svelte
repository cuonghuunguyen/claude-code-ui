<script lang="ts">
  // The `overlays` last part (App.tsx 5107-5123): the shortcuts dialog and the prefix key hint, always mounted so a screen reader announces the hint when it fills in.
  import { prefixTitle } from "@web/shortcut-titles.ts";
  import { keyText } from "@web/shortcuts.ts";
  import { PREFIX_KEYS } from "@web/leader.ts";
  import ShortcutsDialog from "@/composer/shortcuts-dialog.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { locale, t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const specOf = keymap();
  const loc = locale();
</script>

<ShortcutsDialog open={app.cmds.shortcutsOpen} edit={app.cmds.shortcutsEdit} onClose={() => app.cmds.closeShortcuts()} />
<div role="status" aria-live="polite" class="pointer-events-none fixed bottom-3 left-1/2 z-50 w-max max-w-[calc(100vw-24px)] -translate-x-1/2" data-testid="prefix-hint">
  {#if app.cmds.prefixOn}
    <p class="flex flex-wrap justify-center gap-x-3 gap-y-1 rounded-lg bg-card px-3 py-2 text-xs shadow-floating ring-[0.5px] ring-foreground/15">
      <span class="font-medium">{t("app.main.prefixThen", { key: keyText(specOf("leader")) })}</span>
      {#each PREFIX_KEYS as p (p.key)}
        <span class="text-muted-foreground">
          <kbd class="font-sans font-medium text-foreground">{p.key}</kbd>
          {(void loc.locale, prefixTitle(p.id))}
        </span>
      {/each}
      <span class="text-muted-foreground">
        <kbd class="font-sans font-medium text-foreground">Esc</kbd>
        {t("app.main.cancel")}
      </span>
    </p>
  {/if}
</div>
