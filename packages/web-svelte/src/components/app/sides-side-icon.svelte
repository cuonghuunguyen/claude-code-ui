<script lang="ts">
  import ContainerIcon from "@lucide/svelte/icons/container";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import ServerIcon from "@lucide/svelte/icons/server";
  import TerminalSquareIcon from "@lucide/svelte/icons/terminal-square";
  import { LOCAL_SIDE } from "@claude-ui/protocol";
  import { sideKind } from "@web/side-info.ts";
  import { cn } from "@web/lib/utils";
  import { SideLabel, SideState } from "@/lib/context";
  import LabelIcon from "./label-icon.svelte";

  const KIND_ICON = { local: MonitorIcon, wsl: TerminalSquareIcon, docker: ContainerIcon, ssh: ServerIcon } as const;

  /** The icon of a cwd's Side (merged group rows): its custom Label icon, else the icon of its kind (this machine, WSL, Docker, SSH). Decorative: the Side title is in the row's name. */
  let { cwd, class: className }: { cwd: string; class?: string } = $props();
  const labelOf = SideLabel.get();
  const sideState = SideState.get();
  const icon = $derived(labelOf(cwd)?.icon);
  const kind = $derived(sideKind(sideState.of(cwd)?.id ?? LOCAL_SIDE));
  const Kind = $derived(KIND_ICON[kind]);
</script>

{#if icon}
  <LabelIcon {icon} class={cn("inline-grid size-4 text-[11px]", className)} />
{:else}
  <Kind class={cn("size-4 shrink-0 text-faint", className)} aria-hidden="true" data-testid="side-icon" data-kind={kind} />
{/if}
