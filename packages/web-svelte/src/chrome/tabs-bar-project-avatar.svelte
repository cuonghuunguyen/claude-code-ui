<script lang="ts">
  // 16px project initial on the project's color (OpenCode project-avatar-v2).
  import { cn } from "@web/lib/utils";
  import BotIcon from "@lucide/svelte/icons/bot";
  import { avatarColor, projectName } from "@web/tabs.ts";
  import { AvatarColors } from "@/lib/context";
  import { assistantCwd } from "@/lib/runes/assistant-cwd.svelte";
  import { labels } from "@/lib/runes/labels.svelte";
  import LabelIcon from "@/components/app/label-icon.svelte";

  interface Props {
    cwd: string;
    unread?: boolean;
  }

  let { cwd, unread }: Props = $props();
  const colors = AvatarColors.get();
  const stored = labels();
  const c = $derived(avatarColor(cwd, colors.current));
  const folder = assistantCwd();
  const assistant = $derived(folder.current === cwd);
  const icon = $derived(stored.current.projects[cwd]?.icon);
</script>

<span
  class={cn("relative grid size-4 shrink-0 place-items-center rounded-sm font-medium text-[11px] leading-none tabular-nums shadow-[inset_0_0_0_0.5px_var(--border)]", assistant ? "bg-primary/15 text-primary" : ["text-(--av-fg)", !icon && "bg-(--av)"])}
  style="--av: var(--avatar-{c}); --av-fg: var(--avatar-{c}-fg)"
  aria-hidden="true"
>
  {#if assistant}<BotIcon class="size-3" />{:else if icon}<LabelIcon {icon} class="size-4 text-[12px]" />{:else}{[...projectName(cwd)][0]?.toUpperCase()}{/if}
  {#if unread}<span data-dot="unread" class="-top-0.5 -right-0.5 absolute size-1.5 rounded-full bg-info ring-2 ring-background"></span>{/if}
</span>
