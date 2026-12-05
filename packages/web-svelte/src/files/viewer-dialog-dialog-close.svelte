<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { DialogClose } from "@/components/ui/dialog";
  import { t } from "@/lib/runes/i18n.svelte";
</script>

<!-- The X of a dialog header. -->
<DialogClose
  aria-label={t("files.close")}
  data-testid="viewer-close"
  class="grid size-7 shrink-0 place-items-center rounded-md text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 pointer-coarse:size-11"
>
  <XIcon class="size-4" />
</DialogClose>
