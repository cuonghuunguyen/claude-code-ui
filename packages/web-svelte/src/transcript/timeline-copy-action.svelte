<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import { MessageAction } from "@/components/ai-elements/message";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    text: string;
    label?: string;
    class?: string;
  }

  let { text, label, class: className = "" }: Props = $props();
  let copied = $state(false);
  // navigator.clipboard is undefined on a non-secure origin (http://<LAN IP>), so Copy does nothing there.
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => {
        copied = true;
        setTimeout(() => (copied = false), 2000);
      },
      () => {},
    );
</script>

<MessageAction title={t("app.prompt.copy")} label={label ?? t("app.prompt.copyMessage")} class="pointer-coarse:size-11 {className}" onclick={copy}>
  {#if copied}<CheckIcon />{:else}<CopyIcon />{/if}
</MessageAction>
