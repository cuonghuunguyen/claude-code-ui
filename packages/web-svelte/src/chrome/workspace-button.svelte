<script lang="ts">
  // The Workspace switcher at the top of the sidebar (GH-157). The menu is a lazy chunk.
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import OnFirstOpen from "@/components/app/lazy-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "@/shell/app-context.ts";

  const app = useApp();
  let open = $state(false);
  let button = $state<HTMLButtonElement | null>(null);
  const name = $derived(app.workspaces.current?.name ?? t("workspace.all"));
  const load = () => import("./workspace-menu.svelte");
</script>

<button
  bind:this={button}
  type="button"
  class="flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left font-medium text-sm outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
  aria-label={t("workspace.switchLabel", { name })}
  aria-haspopup="menu"
  aria-expanded={open}
  data-testid="workspace-button"
  data-command="workspace.switch"
  onpointerenter={() => void load()}
  onfocus={() => void load()}
  onclick={() => (open = !open)}
>
  {#if app.workspaces.current?.icon}<LabelIcon icon={app.workspaces.current.icon} class="size-4 text-[13px]" />{:else}<LayersIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{/if}
  <span class="min-w-0 flex-1 truncate">{name}</span>
  <ChevronsUpDownIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
</button>
<!-- The menu renders nothing while closed. -->
<OnFirstOpen {open} {load} fallback={nothing} props={{ open, anchor: button, onClose: () => (open = false) }} />

{#snippet nothing()}{/snippet}
