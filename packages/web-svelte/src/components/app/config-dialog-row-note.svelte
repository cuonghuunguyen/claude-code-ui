<script lang="ts">
  import type { RowNote } from "@/lib/runes/switch-saves.svelte.ts";
  /** Why a row's switch went back, directly under the row. */
  let { note }: { note: RowNote } = $props();
</script>

<p role={note.kind === "error" ? "alert" : "status"} class="px-3 pb-1.5 text-[13px] leading-4 [overflow-wrap:anywhere] {note.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}" data-testid="switch-note">{note.text}</p>
