<script lang="ts">
  import { sideStatus } from "@web/side-info.ts";
  import { cn } from "@web/lib/utils";
  import { SideState } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageDetails from "./sides-message-details.svelte";

  /** Status line under a project of a side that is not ready (Starting…, the error summary with Retry and Details, Needs an update with Update). */
  let { cwd, inset = false }: { cwd: string; inset?: boolean } = $props();
  const sideState = SideState.get();
  // Kept here: Starting… (a Retry) has no details, so MessageDetails unmounts; the error that returns opens as the user left it.
  let open = $state(false);
  const side = $derived(sideState.of(cwd));
  const st = $derived(sideStatus(side));
</script>

{#if side && st}
  <div class={cn("py-1 text-muted-foreground text-xs", inset ? "pl-12" : "pl-7")}>
    <p role="status" class="flex items-center gap-2 max-md:min-h-11" data-testid="sidebar-side-status">
      <span class="min-w-0 truncate" title={st.text}>{st.text}</span>
      {#if st.action}
        <button type="button" onclick={() => sideState.act(side.id, st.action === "update" ? "needed" : st.action === "updateRemote" ? "updateRemote" : undefined)} class="h-6 shrink-0 rounded-md border px-2 text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="sidebar-side-action">
          {st.action === "retry" ? t("side.retry") : t("side.update")}
        </button>
      {/if}
    </p>
    {#if st.details}<MessageDetails details={st.details} testId="sidebar-side-details" bind:open />{/if}
  </div>
{/if}
