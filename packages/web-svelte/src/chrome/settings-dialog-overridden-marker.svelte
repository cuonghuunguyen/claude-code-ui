<script lang="ts">
  import FolderCogIcon from "@lucide/svelte/icons/folder-cog";
  import { t } from "@/lib/runes/i18n.svelte";

  /** "Overridden in this project" with a button to the Project settings dialog: text and icon, so the state never rests on colour. `what`: the overridden fields when the marker covers a group. */
  let { id, what, onOpen }: { id: string; what?: string; onOpen?: () => void } = $props();
</script>

<span class="mt-1 flex flex-wrap items-center gap-x-2 text-xs" data-testid={id}>
  <span id="{id}-text" class="inline-flex items-center gap-1 font-medium text-foreground">
    <FolderCogIcon class="size-3.5" aria-hidden="true" />
    {what ? t("settings.overridden.fields", { fields: what }) : t("settings.overridden")}
  </span>
  {#if onOpen}
    <button type="button" onclick={onOpen} class="flex h-6 items-center rounded-md px-1 underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 text-muted-foreground" data-testid="{id}-open">
      {t("settings.overridden.open")}
    </button>
  {/if}
</span>
