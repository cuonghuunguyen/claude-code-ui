<script lang="ts" module>
  export { pastedBlockId } from "@web/pasted-block-id.ts";
  export { default as PasteChips } from "./pasted-text-paste-chips.svelte";

  /** Expanded blocks by id: the open state outlives a remount of the bubble (pending prompt replaced by its echo, a row scrolled out of the window). */
  const expanded = new Set<string>();
</script>

<script lang="ts">
  // Pasted text: prompt-box chips, a full-text viewer and the collapsed block in a user message (GH-441).
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import { untrack } from "svelte";
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
  import { t } from "@/lib/runes/i18n.svelte";
  import { lines, PRE } from "./pasted-text-shared.ts";

  /** A pasted block inside a user message: collapsed, expands on click. `id`: pastedBlockId of the message and the block index. */
  let { body, id }: { body: string; id: string } = $props();
  const defaultOpen = untrack(() => expanded.has(id));
</script>

<Collapsible {defaultOpen} onOpenChange={(open) => void (open ? expanded.add(id) : expanded.delete(id))} class="my-1 w-full min-w-0 rounded-md border-[0.5px] bg-secondary text-sm">
  <CollapsibleTrigger
    data-testid="pasted-block"
    class="group flex min-h-7 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-left text-xs outline-none focus-visible:outline-2 focus-visible:outline-info pointer-coarse:min-h-11 max-md:min-h-11"
  >
    <ChevronRightIcon class="size-3.5 shrink-0 transition-transform group-aria-expanded:rotate-90" />
    <FileTextIcon class="size-3.5 shrink-0 text-muted-foreground" />
    <span>{`${t("session.pasted.titleNoId")}${lines(body)}`}</span>
  </CollapsibleTrigger>
  <CollapsibleContent>
    <pre data-testid="pasted-block-body" class="{PRE} max-h-96 border-t px-2 py-1.5">{body}</pre>
  </CollapsibleContent>
</Collapsible>
