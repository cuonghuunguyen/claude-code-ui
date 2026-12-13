<script lang="ts">
  // "What this container needs" (Open project, Docker): what the install path the container will use needs, a check or cross per item once a check has run.
  import CheckIcon from "@lucide/svelte/icons/check";
  import XIcon from "@lucide/svelte/icons/x";
  import type { SideCheck } from "@claude-ui/protocol";
  import { needsOf } from "@web/container-needs-items.ts";
  import { locale, t } from "@/lib/runes/i18n.svelte";

  let { check }: { check?: SideCheck } = $props();
  const lang = locale();
  // The item names are translated: follow a language change.
  const n = $derived((lang.locale, needsOf(check)));
</script>

<details class="w-full max-w-md shrink-0 rounded-md border border-border text-left text-sm" data-testid="container-needs">
  <summary class="cursor-pointer select-none px-3 py-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:py-3">{t("sidebar.needs.summary")}</summary>
  <div class="flex flex-col gap-3 border-t border-border px-3 py-3">
    {#if n.method === "npm"}
      <p class="text-muted-foreground" data-testid="needs-path">
        {n.reason ? t("sidebar.needs.npmPathReason", { reason: n.reason }) : t("sidebar.needs.npmPath")}
      </p>
    {/if}
    <ul class="flex flex-col gap-1" data-testid="needs-needed">
      {#each n.needed as i (i.name)}
        <li class="flex items-baseline gap-2 [overflow-wrap:anywhere]" data-testid="needs-row" data-ok={i.ok === undefined ? "unknown" : String(i.ok)}>
          {#if i.ok === undefined}
            <span class="size-4 shrink-0" aria-hidden="true"></span>
          {:else}
            {@const tone = i.ok ? "text-success" : i.optional ? "text-muted-foreground" : "text-destructive"}
            {#if i.ok}
              <CheckIcon class="size-4 shrink-0 self-center {tone}" aria-hidden="true" />
            {:else}
              <XIcon class="size-4 shrink-0 self-center {tone}" aria-hidden="true" />
            {/if}
            <span class="sr-only">{t(i.ok ? "sidebar.needs.found" : "sidebar.needs.notFound")}</span>
          {/if}
          <span>{i.name}</span>
        </li>
      {/each}
    </ul>
  </div>
</details>
