<script lang="ts">
  import { t } from "@/lib/runes/i18n.svelte";
  import { ms, type Row } from "./perf-settings.ts";

  let { id, title, rows }: { id: string; title: string; rows: Row[] } = $props();
  const num = "w-16 px-1 text-right font-normal tabular-nums";
</script>

<div class="border-t py-2" data-testid={id}>
  <h4 id={`${id}-title`} class="pb-1 text-sm">{title}</h4>
  {#if rows.length === 0}
    <p class="text-muted-foreground text-xs">{t("perf.nothingYet")}</p>
  {:else}
    <table aria-labelledby={`${id}-title`} class="w-full table-fixed text-xs">
      <thead class="text-muted-foreground">
        <tr>
          <th scope="col" class="px-0 text-left font-normal">{t("perf.name")}</th>
          <th scope="col" class="w-10 px-1 text-right font-normal">n</th>
          <th scope="col" class={num}>p50</th>
          <th scope="col" class={num}>p95</th>
          <th scope="col" class={num}>{t("perf.worst")}</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r (r.name)}
          <tr data-row class="tabular-nums">
            <th scope="row" class="truncate py-0.5 pr-1 text-left font-normal">{r.name}</th>
            <td class="w-10 px-1 text-right">{r.s.n}</td>
            <td class={num}>{ms(r.s.p50)}</td>
            <td class={num}>{ms(r.s.p95)}</td>
            <td class={num}>{ms(r.s.max)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>
