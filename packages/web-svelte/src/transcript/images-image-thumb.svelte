<script lang="ts">
  import { parseOmitted } from "@claude-ui/protocol";
  import X from "@lucide/svelte/icons/x";
  import { cn } from "@web/lib/utils";
  import { trapTab } from "@web/focus-trap.ts";
  import { Dialog, DialogBackdrop, DialogClose, DialogPopup, DialogPortal, DialogTrigger } from "@/components/ui/dialog";
  import { MediaContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { mediaSrc } from "@/lib/runes/media.svelte";
  import MediaNotice from "./media-notice.svelte";

  /** One image in its own aspect ratio (never cropped), a real button that opens it whole in a modal; Esc, the backdrop or Close returns the focus to it. */
  interface Props {
    src: string;
    index: number;
    compact: boolean;
    partId?: string;
  }

  let { src: given, index, compact, partId }: Props = $props();
  const loader = MediaContext.get();
  const n = $derived(index + 1);
  // A large image a snapshot or page left out loads when shown (GH-274).
  const omitted = $derived(!!parseOmitted(given));
  const media = mediaSrc(
    () => loader,
    () => partId ?? "",
    () => index,
    () => omitted && !!partId,
    () => (omitted ? undefined : given),
  );
</script>

{#if !media.src}
  <MediaNotice failed={media.failed} retry={media.retry} label={t("files.image.n", { n })} class="h-24 w-40" />
{:else}
  <Dialog>
    <DialogTrigger aria-label={t("files.image.view", { n })} class="block cursor-zoom-in rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <img src={media.src} alt={t("files.image.n", { n })} class={cn("block h-auto w-auto rounded-md border object-contain", compact ? "max-h-16 max-w-32" : "max-h-40 max-w-64")} />
    </DialogTrigger>
    <DialogPortal>
      <DialogBackdrop class="fixed inset-0 z-50 bg-black/80" />
      <DialogPopup onkeydown={trapTab} aria-label={t("files.image.n", { n })} aria-modal="true" data-testid="image-lightbox" class="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 outline-none">
        <img src={media.src} alt={t("files.image.n", { n })} class="block h-auto max-h-[90vh] w-auto max-w-[90vw] rounded-md object-contain" />
        <DialogClose aria-label={t("files.image.close")} class="absolute top-2 right-2 grid size-11 place-items-center rounded-full bg-black/60 text-white outline-none hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-ring">
          <X class="size-5" />
        </DialogClose>
      </DialogPopup>
    </DialogPortal>
  </Dialog>
{/if}
