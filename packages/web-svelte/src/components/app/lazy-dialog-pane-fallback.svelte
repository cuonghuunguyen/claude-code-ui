<script lang="ts">
  import { Skeleton } from "@/components/ui/skeleton";
</script>

<!-- Fallback of a lazy pane (Files, Changes, Artifacts, the pairing form): fills the pane's flex slot with skeleton rows, so the pane does not resize when its content arrives. -->
<div aria-hidden="true" data-testid="pane-skeleton" class="flex min-h-0 flex-1 flex-col gap-2 p-3">
  <Skeleton class="h-6 w-1/3" />
  <Skeleton class="h-4 w-full" />
  <Skeleton class="h-4 w-5/6" />
  <Skeleton class="h-4 w-2/3" />
</div>
