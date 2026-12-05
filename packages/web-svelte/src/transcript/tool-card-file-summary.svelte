<script lang="ts">
  // File name, then its directory relative to cwd; a narrow row cuts the directory from the left first, then the name; the range stays.
  import { filePath } from "@web/tools.ts";
  import { CwdContext } from "@/lib/context";

  let { path, range }: { path: string; range: string } = $props();
  const cwd = CwdContext.get();
  const file = $derived(filePath(path, cwd.current));
</script>

<span class="flex min-w-0 items-center gap-1.5 text-muted-foreground">
  <span data-testid="file-name" class="min-w-0 truncate">
    {file.name}
  </span>
  {#if file.dir}
    <span data-testid="file-dir" class="min-w-0 shrink-[1000] truncate [direction:rtl]">
      <bdi>{file.dir}</bdi>
    </span>
  {/if}
  {#if range}
    <span data-testid="read-range" class="shrink-0">
      · {range}
    </span>
  {/if}
</span>
