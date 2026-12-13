<script lang="ts">
  // `<EditorSync>` (App.tsx 4674): the one editor sync of the shared store, for every Files view. `client` is fixed for the rune: the host is keyed by it.
  import type { Client } from "./app-types.ts";
  import { editorSync } from "@/lib/runes/editor-sync.svelte";
  import { useApp } from "./app-context.ts";

  let { client }: { client: Client } = $props();
  const app = useApp();
  // svelte-ignore state_referenced_locally
  editorSync(
    app.panels.editors,
    client,
    () => app.conn.status,
    () => app.panels.changedPaths,
  );
</script>
