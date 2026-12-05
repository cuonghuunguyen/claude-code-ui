<script lang="ts">
  // The graph's own copy of changes-panel's `KindBadge` (a React export of changes-panel.tsx; never imported).
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";

  let { kind, untracked }: { kind: "A" | "D" | "M" | "R"; untracked?: boolean } = $props();
  const KIND_KEY = { A: "files.changes.added", D: "files.changes.deleted", M: "files.changes.modified", R: "files.changes.renamed", U: "files.changes.untracked" } as const;
  const KIND_COLOR = { A: "text-success", D: "text-destructive", M: "text-info", R: "text-warning", U: "text-destructive" } as const;
  /** The badge letter of a row: untracked additions show `U`. */
  const k = $derived(kind === "A" && untracked ? "U" : kind);
</script>

<span class={cn("w-4 shrink-0 text-center font-[530] font-mono text-[11px]", KIND_COLOR[k])} title={t(KIND_KEY[k])} data-testid="change-badge">{k}</span>
