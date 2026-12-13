<script lang="ts">
  import CoffeeIcon from "@lucide/svelte/icons/coffee";
  import type { KeepAwakeStatus } from "@web/keep-awake.ts";
  import { keepAwakeTitle } from "@web/keep-awake-title.ts";
  import IconButton from "@/chrome/tabs-bar-icon-button.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    status: KeepAwakeStatus;
    error?: string;
    onToggle: () => void;
    class?: string;
    testId: string;
  }

  let { status, error, onToggle, class: className, testId }: Props = $props();
</script>

<IconButton class={className} label={t("awake.label")} title={keepAwakeTitle(status, error, t)} pressed={status !== "off" && status !== "unsupported"} disabled={status === "unsupported"} onClick={onToggle} {testId} command="awake.toggle">
  <CoffeeIcon class={status === "refused" ? "text-warning" : undefined} />
</IconButton>
