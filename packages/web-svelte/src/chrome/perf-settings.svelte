<script lang="ts">
  import { untrack } from "svelte";
  import { PERF_CLIENT_MARKS, type PerfReport } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { downloadBlob } from "@web/download.ts";
  import { WEB_VERSION } from "@web/version.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { POLL_MS, describeEvent, mb, ms, stamp, top } from "./perf-settings.ts";
  import Sparkline from "./perf-settings-sparkline.svelte";
  import Table from "./perf-settings-table.svelte";

  let { request }: { request: <T>(msg: Request) => Promise<T> } = $props();

  let report = $state.raw<PerfReport>();
  let error = $state<string>();
  const load = () => {
    request<PerfReport>({ type: "perf.report" }).then(
      (r) => ((report = r), (error = undefined)),
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
  };
  $effect(() => {
    untrack(load);
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  });

  const d = $derived(report?.daemon);
  const cpu = $derived(d?.memory.flatMap((m) => (m.cpu === undefined ? [] : [m.cpu])) ?? []);
  const exportJson = () => {
    if (!report) return;
    downloadBlob(`claude-ui-perf-${stamp(new Date())}.json`, new Blob([JSON.stringify({ app: { web: WEB_VERSION }, report }, null, 2)], { type: "application/json" }));
  };
  const clear = () => void request({ type: "perf.clear" }).then(load, (e: unknown) => (error = e instanceof Error ? e.message : String(e)));
</script>

{#snippet row(id: string, label: string, value: string, hint?: string)}
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11" data-testid={id}>
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{label}</span>
      {#if hint}<span class="block text-muted-foreground text-xs">{hint}</span>{/if}
    </div>
    <span class="shrink-0 text-sm tabular-nums">{value}</span>
  </div>
{/snippet}

<section aria-label={t("perf.results")} class="flex flex-col" data-testid="perf-section">
  {#if error}<p class="py-2 text-destructive text-xs" role="alert">{error}</p>{/if}
  {#if !d && !error}<p class="text-muted-foreground text-sm">{t("settings.loading")}</p>{/if}
  {#if d}
    {#if !d.monitor}<p class="border-t py-2 text-muted-foreground text-xs">{t("perf.monitorOff")}</p>{/if}
    {@render row("perf-eld", t("perf.eld"), ms(d.eld.excessP95), t("perf.eldHint", { idle: ms(d.eld.idleP50), worst: ms(d.eld.excessMax) }))}
    {@render row("perf-elu", t("perf.elu"), `${(d.elu * 100).toFixed(1)} %`, t("perf.eluHint"))}
    {#if cpu.length > 0}{@render row("perf-cpu", t("perf.cpu"), t("perf.cpuValue", { last: cpu.at(-1)!, max: Math.max(...cpu) }), t("perf.cpuHint"))}{/if}
    <Table id="perf-slowest" title={t("perf.slowest")} rows={top(d.handlers, d.spans)} />
    {#if d.client}
      {@const client = d.client}
      <Table id="perf-first-send" title={t("perf.firstSend")} rows={PERF_CLIENT_MARKS.filter((k) => client[k]?.n).map((k) => ({ name: t(`perf.mark.${k}`), s: client[k]! }))} />
    {/if}
    {#if d.queue}<Table id="perf-queue" title={t("perf.queue")} rows={top(d.queue)} />{/if}
    <Table id="perf-processes" title={t("perf.processes")} rows={top(d.children)} />
    <div class="border-t py-2" data-testid="perf-events">
      <h4 class="pb-1 text-sm">{t("perf.events")}</h4>
      {#if d.worst.length === 0}
        <p class="text-muted-foreground text-xs">{t("perf.nothingYet")}</p>
      {:else}
        <ul class="text-xs">
          {#each d.worst.slice(0, 8) as w, i (i)}
            <li class="flex gap-2 py-0.5">
              <span class="min-w-0 flex-1 truncate">{describeEvent(w)}</span>
              <span class="shrink-0 tabular-nums">{ms(w.ms)}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
    <div class="border-t py-2" data-testid="perf-memory">
      <div class="flex items-baseline justify-between pb-1">
        <h4 class="text-sm">{t("perf.memory")}</h4>
        {#if d.memory.length > 0}<span class="text-muted-foreground text-xs tabular-nums">{t("perf.memoryValue", { rss: mb(d.memory.at(-1)!.rss), heap: mb(d.memory.at(-1)!.heapUsed) })}</span>{/if}
      </div>
      <Sparkline memory={d.memory} />
    </div>
    {@render row("perf-cost", t("perf.cost"), `${ms(d.cost.ownMs)} (${d.cost.wallMs > 0 ? ((d.cost.ownMs / d.cost.wallMs) * 100).toFixed(3) : "0"} %)`, t("perf.costHint"))}
    <div class="flex gap-2 border-t pt-2">
      <Button variant="outline" onclick={clear} class="max-md:h-11" data-testid="perf-clear">{t("perf.clear")}</Button>
      <Button variant="outline" onclick={exportJson} class="max-md:h-11" data-testid="perf-export">{t("perf.export")}</Button>
    </div>
  {/if}
</section>
