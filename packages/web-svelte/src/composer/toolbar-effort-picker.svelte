<script lang="ts">
  import type { Effort } from "@claude-ui/protocol";
  import BrainIcon from "@lucide/svelte/icons/brain";
  import { EFFORT_LABEL } from "@web/toolbar-options.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import Chooser from "./toolbar-chooser.svelte";

  interface Props {
    efforts: Effort[];
    effort: Effort;
    onEffort: (e: Effort) => void;
    class?: string;
  }

  let { efforts, effort, onEffort, class: className = "shrink-0" }: Props = $props();
</script>

<Chooser label={t("app.toolbar.thinkingEffort")} testId="effort-select" value={effort} onChange={onEffort} icon={BrainIcon} items={efforts.map((e) => ({ value: e, label: t(EFFORT_LABEL[e]) }))} class={className} />
