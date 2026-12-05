<script lang="ts">
  import type { SessionInfo } from "@claude-ui/protocol";
  import { Skeleton } from "@/components/ui/skeleton";
  import { t } from "@/lib/runes/i18n.svelte";
  import { phone } from "@/lib/runes/narrow.svelte";
  import SkeletonComposer from "./session-skeleton-skeleton-composer.svelte";
  import SkeletonHeader from "./session-skeleton-skeleton-header.svelte";

  interface Props {
    session?: Pick<SessionInfo, "cwd" | "engine">;
    place?: string;
  }

  let { session, place }: Props = $props();
  const isPhone = phone();
</script>

<!-- An existing session whose subscribe reply is on its way (GH-774): SessionPane's layout with placeholders, replaced in place. -->
<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="session-skeleton" aria-busy="true">
  {#if !isPhone.current}<SkeletonHeader cwd={session?.cwd} {place} engine={session?.engine} />{/if}
  <span role="status" class="sr-only">
    {t("app.main.loading")}
  </span>
  <div class="min-h-0 flex-1 overflow-hidden">
    <div class="mx-auto flex w-full max-w-[800px] flex-col gap-6 px-4 py-6 2xl:max-w-[1000px]" data-testid="timeline-skeleton">
      {#each [0, 1] as i (i)}
        <Skeleton class="ml-auto h-10 w-2/5 rounded-2xl" />
        <div class="flex flex-col gap-2">
          <Skeleton class="h-3 w-11/12" />
          <Skeleton class="h-3 w-3/4" />
          <Skeleton class="h-3 w-3/5" />
        </div>
      {/each}
    </div>
  </div>
  <SkeletonComposer />
</div>
