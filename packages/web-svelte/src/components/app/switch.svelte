<script lang="ts">
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The extension's plugin switch: `role="switch"`, Enter/Space toggle; OpenCode's 28×16 switch look, 44 px hit area on touch. */
  type Props = { on: boolean; label: string; held: boolean; onToggle: (on: boolean) => void; title?: string; describedBy?: string; testId?: string; text?: string; saving?: boolean };
  let { on, label, held, onToggle, title, describedBy, testId = "plugin-switch", text, saving = false }: Props = $props();
</script>

<button
  type="button"
  role="switch"
  aria-checked={on}
  aria-label={label}
  aria-describedby={describedBy}
  aria-disabled={held}
  title={title ?? (on ? t("session.pluginsDialog.switchOff") : t("session.pluginsDialog.switchOn"))}
  onclick={() => !held && onToggle(!on)}
  class={cn("group rounded-md outline-none", text ? "flex h-7 items-center gap-1.5 px-1 max-md:h-11" : "grid size-7 place-items-center max-md:size-11")}
  data-testid={testId}
  data-saving={saving || undefined}
>
  <span
    class={cn(
      "flex h-4 w-7 items-center rounded-[3px] border transition-colors group-focus-visible:ring-2 group-focus-visible:ring-ring",
      on ? "border-foreground bg-foreground" : "border-border bg-secondary group-hover:bg-accent",
      held && "opacity-50",
      saving && "motion-safe:animate-pulse",
    )}
  >
    <span class={cn("size-3.5 rounded-[2px] bg-background shadow-sm transition-transform", on ? "translate-x-[12px]" : "-translate-x-px ring-1 ring-border")}></span>
  </span>
  {#if text}<span class="text-muted-foreground text-xs">{text}</span>{/if}
</button>
