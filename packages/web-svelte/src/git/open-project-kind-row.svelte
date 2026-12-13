<script lang="ts">
  // One chip per kind (the machine, WSL, Docker). Arrows move the focus between them, Enter or Space picks: moving never sets a side up.
  import type { SideKind } from "@web/side-info.ts";
  import { cn } from "@web/lib/utils";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = { kinds: SideKind[]; kind: SideKind; label: (k: SideKind) => string; localIcon?: string; onChoose: (k: SideKind) => void };
  let { kinds, kind, label, localIcon, onChoose }: Props = $props();
  const refs: (HTMLButtonElement | null)[] = [];
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? i + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? kinds.length - 1 : undefined;
    if (to === undefined) return;
    e.preventDefault();
    refs[(to + kinds.length) % kinds.length]?.focus();
  };
</script>

<div role="radiogroup" aria-label={t("sidebar.op.whereToOpen")} class="flex shrink-0 gap-1" data-testid="side-chooser">
  {#each kinds as k, i (k)}
    <button
      bind:this={refs[i]}
      role="radio"
      aria-checked={k === kind}
      tabindex={k === kind ? 0 : -1}
      onclick={() => onChoose(k)}
      onkeydown={(e) => onKeyDown(e, i)}
      class={cn(
        "h-7 rounded-md px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11",
        k === kind ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
      )}
      data-testid="side-kind"
    >
      {#if k === "local" && localIcon}<LabelIcon icon={localIcon} class="mr-1.5 inline-grid size-4 align-text-bottom text-[13px]" />{/if}
      {label(k)}
    </button>
  {/each}
</div>
