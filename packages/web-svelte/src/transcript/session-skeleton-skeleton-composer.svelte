<script lang="ts">
  import { Skeleton } from "@/components/ui/skeleton";
</script>

<!-- The prompt box placeholder, same wrapper as SessionPane's dock, so the box does not move when the pane replaces it. -->
<div class="relative mx-auto flex w-full max-w-3xl flex-col gap-2 p-4 max-sm:px-2 max-sm:py-2">
  <Skeleton class="h-[104px] w-full rounded-lg" data-testid="prompt-skeleton" />
</div>
