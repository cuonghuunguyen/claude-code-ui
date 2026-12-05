<script lang="ts" module>
  // File-type icons as OpenCode's FileIcon: its file name and extension maps and sprite symbols (material icon theme). file-icons.json and public/file-icons.svg are generated from it.
  import maps from "@web/file-icons.json";
  import { baseName } from "@web/paths.ts";

  const names: Record<string, string> = maps.names;
  const extensions: Record<string, string> = maps.extensions;

  /** By whole file name, then the longest dotted suffix ("d.ts" before "ts"), else OpenCode's default. */
  export function fileIconName(path: string) {
    const base = baseName(path).toLowerCase();
    if (names[base]) return names[base];
    const suffixes = [base, ...[...base.matchAll(/\./g)].map((m) => base.slice(m.index + 1))].filter(Boolean);
    for (const s of suffixes.sort((a, b) => b.length - a.length)) if (extensions[s]) return extensions[s];
    return "Document";
  }
</script>

<script lang="ts">
  let { path, class: className }: { path: string; class?: string } = $props();
  const name = $derived(fileIconName(path));
</script>

<svg class={className} aria-hidden="true" data-icon={name}>
  <use href={`/file-icons.svg#${name}`} />
</svg>
