<script lang="ts">
  import { capabilityLine } from "@web/addons.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The declared capabilities of an addon, one line each. */
  let { caps }: { caps: string[] } = $props();
</script>

<ul class="flex flex-col gap-1 text-sm">
  {#each caps as c (c)}
    {@const l = capabilityLine(c)}
    <li class="[overflow-wrap:anywhere]" data-testid="addons-capability">
      {t(l.key, l.vars)}
    </li>
  {/each}
</ul>
