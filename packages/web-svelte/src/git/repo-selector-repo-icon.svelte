<script lang="ts">
  // The VS Code Repositories view's icons: an archive for a submodule, a repo glyph otherwise.
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import BookMarkedIcon from "@lucide/svelte/icons/book-marked";
  import type { GitRepo } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";

  interface Props {
    kind: GitRepo["kind"];
    class?: string;
  }

  let { kind, class: className }: Props = $props();
  const Icon = $derived(kind === "submodule" ? ArchiveIcon : BookMarkedIcon);
</script>

<Icon class={cn("size-4 shrink-0", className)} data-icon={kind === "submodule" ? "archive" : "repo"} aria-hidden="true" />
