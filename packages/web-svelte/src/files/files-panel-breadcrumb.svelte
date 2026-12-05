<script lang="ts">
  // The file's path below `cwd` as folders (a click reveals one in the tree) and the file name.
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import { relPath } from "@web/paths.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { narrow as narrowRune } from "@/lib/runes/narrow.svelte";

  let { path, cwd, onFolder }: { path: string; cwd: string; onFolder?: (dir: string) => void } = $props();

  const narrow = narrowRune();
  const rel = $derived(relPath(path, cwd));
  const parts = $derived(rel.split(/[\\/]/).filter(Boolean));
  const base = $derived(rel === path ? "" : path.slice(0, path.length - rel.length));
  const sep = $derived(path.includes("\\") && !path.includes("/") ? "\\" : "/");
  const collapse = $derived(narrow.current && parts.length > 4);
</script>

{#if !onFolder}
  <!-- A standalone file tab (GH-1112) has no folder to reveal: the full path as text, cut at its start. -->
  <nav aria-label={t("files.panel.breadcrumb")} class="min-w-0 max-md:basis-full md:flex-1" title={path}>
    <span class="block truncate text-left font-mono text-muted-foreground" dir="rtl">
      <bdi>{path}</bdi>
    </span>
  </nav>
{:else if parts.length === 1 && rel !== path}
  <!-- A file at the cwd root has no folders: its name alone would repeat the tab label. The spacer keeps the buttons right-aligned. -->
  <span class="md:flex-1"></span>
{:else}
  <nav aria-label={t("files.panel.breadcrumb")} class="min-w-0 max-md:basis-full md:flex-1" title={path}>
    <ol class="flex min-w-0 items-center font-mono text-muted-foreground">
      {#each parts as part, i (i)}
        {@const last = i === parts.length - 1}
        <!-- A narrow screen keeps the first and last folder and the file; the folders between become one "…". -->
        {#if collapse && i > 0 && i < parts.length - 2}
          {#if i === 1}
            <li class="flex shrink-0 items-center" title={parts.slice(1, -2).join(sep)}>
              <span aria-hidden="true">…</span>
              <ChevronRightIcon class="mx-0.5 size-3 shrink-0 text-faint" aria-hidden="true" />
            </li>
          {/if}
        {:else}
          <li class={`flex items-center ${last ? "min-w-[6ch] shrink" : "min-w-0 shrink-[1000] overflow-hidden"}`}>
            {#if last}
              <span class="flex min-w-0 items-center gap-1 text-foreground" aria-current="page">
                <FileIcon {path} class="size-4 shrink-0" />
                <span class="truncate">{part}</span>
              </span>
            {:else}
              <button
                type="button"
                class="min-w-0 max-w-[16ch] truncate rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
                onclick={() => onFolder(base + parts.slice(0, i + 1).join(sep))}
              >
                {part}
              </button>
              <ChevronRightIcon class="mx-0.5 size-3 shrink-0 text-faint" aria-hidden="true" />
            {/if}
          </li>
        {/if}
      {/each}
    </ol>
  </nav>
{/if}
