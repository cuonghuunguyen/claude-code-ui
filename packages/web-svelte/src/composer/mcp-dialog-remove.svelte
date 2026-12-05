<script lang="ts">
  import type { ConfigScope } from "@claude-ui/protocol";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  /** "Remove" with the extension's inline confirmation. */
  type Props = { name: string; scope: ConfigScope; disabled: boolean; removing: boolean; onRemove: () => void };
  let { name, scope, disabled, removing, onRemove }: Props = $props();
  let confirm = $state(false);
</script>

{#if !confirm}
  <Button variant="destructive" class="max-md:h-11" {disabled} onclick={() => (confirm = true)} data-testid="mcp-remove">
    {t("session.mcpDialog.remove")}
  </Button>
{:else}
  <div class="flex w-full flex-wrap items-center gap-2" data-testid="mcp-remove-confirm">
    <span class="text-sm">
      {t("session.mcpDialog.removeConfirm", { name, scope })}
    </span>
    <Button variant="destructive" class="max-md:h-11" {disabled} onclick={onRemove}>
      {removing ? t("session.mcpDialog.removing") : t("session.mcpDialog.confirmRemove")}
    </Button>
    <Button variant="secondary" class="max-md:h-11" {disabled} onclick={() => (confirm = false)} {@attach (el) => el.focus()}>
      {t("session.mcpDialog.cancel")}
    </Button>
  </div>
{/if}
