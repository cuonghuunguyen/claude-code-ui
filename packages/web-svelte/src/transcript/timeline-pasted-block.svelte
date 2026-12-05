<script lang="ts">
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import { newlineCount } from "@web/pasted-text.ts";
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
  import { t } from "@/lib/runes/i18n.svelte";
  import { isPastedOpen, setPastedOpen } from "./timeline.ts";

  // A pasted block inside a user message (React PastedBlock, pasted-text.tsx): collapsed, expands on click. `id`: pastedBlockId of the message and the block index.
  // Local copy until the composer area ports pasted-text; the open state is kept outside (a remount keeps it).
  let { body, id }: { body: string; id: string } = $props();
  const PRE = "m-0 overflow-auto whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]";
  const lines = (b: string) => {
    const k = newlineCount(b);
    return k === 0 ? "" : t("session.pasted.lines", { count: k });
  };
</script>

<Collapsible defaultOpen={isPastedOpen(id)} onOpenChange={(open) => setPastedOpen(id, open)} class="my-1 w-full min-w-0 rounded-md border-[0.5px] bg-secondary text-sm">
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
