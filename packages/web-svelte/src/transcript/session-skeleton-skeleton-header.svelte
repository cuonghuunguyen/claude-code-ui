<script lang="ts">
  import type { SessionInfo } from "@claude-ui/protocol";
  import { projectName } from "@web/tabs.ts";
  import { Skeleton } from "@/components/ui/skeleton";
  import EngineTag from "@/components/app/engine-tag.svelte";
  import SideBadge from "@/components/app/sides.svelte";
  import ProjectAvatar from "../chrome/tabs-bar-project-avatar.svelte";

  interface Props {
    cwd?: string;
    place?: string;
    engine?: SessionInfo["engine"];
  }

  let { cwd, place, engine }: Props = $props();
</script>

<!-- The header row of SessionPane (GH-774): where the session is. No `cwd` yet (the session list is not there): bars of the same size. -->
<header class="flex h-12 shrink-0 items-center gap-2 border-b px-4" data-testid="session-header" data-part="session-header">
  {#if cwd}
    <ProjectAvatar {cwd} />
    <span class="min-w-0 truncate font-medium" title={cwd} data-testid="session-project">
      {place ?? projectName(cwd)}
    </span>
    <SideBadge {cwd} />
    {#if engine}<EngineTag {engine} />{/if}
    <span class="min-w-0 truncate text-muted-foreground" title={cwd}>
      {cwd}
    </span>
  {:else}
    <Skeleton class="size-4 rounded-sm" />
    <Skeleton class="h-3 w-28" />
    <Skeleton class="h-3 w-48" />
  {/if}
</header>
