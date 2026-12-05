<script lang="ts">
  // Run in background (GH-440): always visible while the command runs (a transient action), 44 px below md.
  import SendToBack from "@lucide/svelte/icons/send-to-back";
  import { cn } from "@web/lib/utils";
  import { keyText } from "@web/shortcuts.ts";
  import { OPEN_CLASS } from "@web/tool-card-logic.ts";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    pending: boolean;
    onClick: () => void;
  }

  let { pending, onClick }: Props = $props();
  const specOf = keymap();
  const keys = $derived(keyText(specOf("shell.background")));
</script>

<button
  type="button"
  aria-label={t("session.toolCard.background")}
  title={keys ? t("session.toolCard.backgroundKeys", { keys }) : t("session.toolCard.background")}
  data-testid="run-in-background"
  data-command="shell.background"
  disabled={pending}
  aria-busy={pending}
  onclick={onClick}
  class={cn(OPEN_CLASS.replace("opacity-0 ", ""), "disabled:cursor-default disabled:opacity-50")}
>
  <SendToBack aria-hidden="true" class="size-4" />
</button>
