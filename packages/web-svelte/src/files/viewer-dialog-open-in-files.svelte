<script lang="ts">
  // Header buttons: the file in the Files tab (editable, with the tree), at `line` when the viewer shows one; and as a main-area tab (GH-399).
  import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
  import SquareArrowOutUpRightIcon from "@lucide/svelte/icons/square-arrow-out-up-right";
  import { inDir } from "@web/paths.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  let { path, line, onOpen, onTab, cwd }: { path: string; line?: number; onOpen?: (path: string, line?: number) => void; onTab?: (path: string) => void; cwd: string } = $props();
</script>

{#if onOpen}
  {#if onTab && inDir(path, cwd)}
    <Button size="icon-sm" variant="ghost" class="max-md:size-11" onclick={() => onTab(path)} title={t("files.openInTab")} aria-label={t("files.openInTab")} data-testid="viewer-open-tab">
      <ExternalLinkIcon />
    </Button>
  {/if}
  <Button size="icon-sm" variant="ghost" class="max-md:size-11" onclick={() => onOpen(path, line)} title={t("files.viewer.openInFiles")} aria-label={t("files.viewer.openInFiles")} data-testid="viewer-open-editor">
    <SquareArrowOutUpRightIcon />
  </Button>
{/if}
