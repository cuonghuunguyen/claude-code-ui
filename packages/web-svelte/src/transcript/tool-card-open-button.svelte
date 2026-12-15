<script lang="ts">
  // Open-in-popup button right of a card header: hover, keyboard focus, open card, always on touch (like the chevron).
  import Maximize2 from "@lucide/svelte/icons/maximize-2";
  import type { OpenViewer, ViewerTarget } from "@web/viewer.ts";
  import { OPEN_CLASS } from "@web/tool-card-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  let { target, onOpen, label }: { target: ViewerTarget; onOpen: OpenViewer; label: string } = $props();
</script>

<button
  type="button"
  aria-label={label}
  title={target.kind === "file" ? t("session.toolCard.openFileTitle") : t("session.permission.openViewer")}
  data-testid="viewer-open"
  onclick={(e) => onOpen(target, e.currentTarget)}
  class={OPEN_CLASS}
>
  <Maximize2 aria-hidden="true" class="size-4" />
</button>
