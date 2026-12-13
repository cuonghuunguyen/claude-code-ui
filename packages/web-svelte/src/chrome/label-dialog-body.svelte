<script lang="ts">
  import { LABEL_EMOJI_MAX, LABEL_ICON_MAX, LABEL_ICON_PX, LABEL_NAME_MAX, type Label } from "@claude-ui/protocol";
  import { cn } from "@web/lib/utils";
  import { trapTab } from "@web/focus-trap.ts";
  import { clampPan, rezoom, scaleOf, sourceRect } from "@web/icon-crop.ts";
  import { iconSrc } from "@web/labels.ts";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { Button } from "@/components/ui/button";
  import { DialogBackdrop, DialogPopup, DialogPortal, DialogTitle } from "@/components/ui/dialog";
  import { focusOnMount } from "@/lib/focus-on-mount";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    title: string;
    fallbackName: string;
    label?: Label;
    onSave: (label: Label | undefined) => Promise<void>;
    onClose: () => void;
    iconPx?: number;
    iconMax?: number;
    finalFocus?: () => HTMLElement | null;
  };
  let { title, fallbackName, label, onSave, onClose, finalFocus, iconPx = LABEL_ICON_PX, iconMax = LABEL_ICON_MAX }: Props = $props();

  const INPUT = "h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  const VIEW = 192;
  const MAX_FILE = 10 * 1024 * 1024;
  const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  type Mode = "none" | "emoji" | "image";
  type Pic = { img: HTMLImageElement; url: string; w: number; h: number; zoom: number; ox: number; oy: number };

  // The body mounts per open: the draft starts from the saved label.
  // svelte-ignore state_referenced_locally
  const kept = iconSrc(label?.icon);
  // svelte-ignore state_referenced_locally
  let name = $state(label?.name ?? "");
  // svelte-ignore state_referenced_locally
  let mode = $state<Mode>(!label?.icon ? "none" : kept ? "image" : "emoji");
  // svelte-ignore state_referenced_locally
  let emoji = $state(label?.icon && !kept ? label.icon : "");
  let pic = $state.raw<Pic>();
  let error = $state("");
  let busy = $state(false);
  const picUrl = $derived(pic?.url);
  $effect(() => {
    const url = picUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  });
  let drag: { x: number; y: number; ox: number; oy: number } | undefined;

  function choose(file: File | undefined) {
    if (!file) return;
    if (!TYPES.includes(file.type)) return (error = t("label.errType"));
    if (file.size > MAX_FILE) return (error = t("label.errSize"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      error = "";
      const { naturalWidth: w, naturalHeight: h } = img;
      const s = scaleOf(w, h, VIEW, 1);
      pic = { img, url, w, h, zoom: 1, ...clampPan(w, h, VIEW, 1, (VIEW - w * s) / 2, (VIEW - h * s) / 2) };
    };
    img.onerror = () => (URL.revokeObjectURL(url), (error = t("label.errDecode")));
    img.src = url;
  }
  const pan = (ox: number, oy: number) => (pic = pic && { ...pic, ...clampPan(pic.w, pic.h, VIEW, pic.zoom, ox, oy) });
  const zoom = (z: number) => (pic = pic && { ...pic, zoom: z, ...rezoom(pic.w, pic.h, VIEW, pic.zoom, pic.ox, pic.oy, z) });
  const down = (e: PointerEvent) => {
    if (!pic) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, ox: pic.ox, oy: pic.oy };
  };
  const move = (e: PointerEvent) => drag && pan(drag.ox + e.clientX - drag.x, drag.oy + e.clientY - drag.y);
  const key = (e: KeyboardEvent) => {
    const d = ({ ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] } as Record<string, number[]>)[e.key];
    if (!d || !pic) return;
    e.preventDefault();
    pan(pic.ox + d[0]!, pic.oy + d[1]!);
  };

  /** The icon to save: undefined = none. */
  function icon(): string | undefined {
    if (mode === "emoji") return emoji.trim() || undefined;
    if (mode !== "image") return undefined;
    if (!pic) return kept;
    const c = document.createElement("canvas");
    c.width = c.height = iconPx;
    const { sx, sy, size } = sourceRect(pic.w, pic.h, VIEW, pic.zoom, pic.ox, pic.oy);
    c.getContext("2d")!.drawImage(pic.img, sx, sy, size, size, 0, 0, iconPx, iconPx);
    // A browser without WebP encoding answers PNG, which the daemon accepts too.
    const url = (iconPx > LABEL_ICON_PX ? [0.85, 0.6, 0.4] : [0.85, 0.6]).map((q) => c.toDataURL("image/webp", q)).find((u) => u.length <= iconMax);
    if (!url) throw new Error(t("label.errBig"));
    return url;
  }
  async function save(l?: () => Label | undefined) {
    busy = true;
    try {
      const v = l?.();
      await onSave(v && (v.name || v.icon) ? v : undefined);
      onClose();
    } catch (e) {
      error = (e as Error).message;
      busy = false;
    }
  }
  const reset = () => void save();
  const submit = () => void save(() => ({ name: name.trim() || undefined, icon: icon() }));
  const preview = $derived(mode === "emoji" ? emoji.trim() : mode === "image" ? (pic ? undefined : kept) : undefined);
  const scale = $derived(pic ? scaleOf(pic.w, pic.h, VIEW, pic.zoom) : 1);
</script>

<DialogPortal>
  <DialogBackdrop class="fixed inset-0 z-50 bg-overlay" />
  <DialogPopup
    finalFocus={finalFocus ? () => finalFocus() ?? true : undefined}
    onkeydown={trapTab}
    class="-translate-x-1/2 fixed top-[max(48px,calc((100dvh-560px)/2))] left-1/2 z-50 flex max-h-[min(100dvh-96px,640px)] w-[min(100vw-24px,420px)] flex-col rounded-2xl border bg-card text-foreground shadow-floating outline-none max-sm:top-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-screen max-sm:rounded-none"
    data-testid="label-dialog"
    aria-modal="true"
  >
    <div class="px-4 pt-4 pb-2">
      <DialogTitle class="font-medium text-[15px] tracking-[-0.13px]">{title}</DialogTitle>
    </div>
    <form
      class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-2"
      onsubmit={(e) => (e.preventDefault(), !busy && submit())}
    >
      <label class="flex flex-col gap-1 text-sm">
        {t("label.name")}
        <input bind:value={name} placeholder={fallbackName} maxlength={LABEL_NAME_MAX} {@attach focusOnMount} class={INPUT} data-testid="label-name" />
      </label>
      <fieldset class="flex flex-col gap-2">
        <legend class="pb-1 text-sm">{t("label.icon")}</legend>
        <div role="radiogroup" aria-label={t("label.icon")} class="flex gap-1">
          {#each ["none", "emoji", "image"] as const as m (m)}
            <button
              type="button"
              role="radio"
              aria-checked={mode === m}
              onclick={() => ((mode = m), (error = ""))}
              class={cn("h-8 flex-1 rounded-md border px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11", mode === m ? "bg-accent font-medium" : "hover:bg-accent")}
              data-testid={`label-icon-${m}`}
            >
              {t(`label.${m}`)}
            </button>
          {/each}
        </div>
        {#if mode === "emoji"}
          <div class="flex items-center gap-2">
            <input bind:value={emoji} placeholder={t("label.emojiPlaceholder")} aria-label={t("label.emoji")} maxlength={LABEL_EMOJI_MAX} class={INPUT} data-testid="label-emoji" />
            {#if preview}<LabelIcon icon={preview} class="size-8 text-2xl" />{/if}
          </div>
        {/if}
        {#if mode === "image"}
          <div class="flex flex-col gap-2">
            <input type="file" accept={TYPES.join(",")} aria-label={t("label.choose")} onchange={(e) => (choose(e.currentTarget.files?.[0]), (e.currentTarget.value = ""))} class="max-w-full text-sm max-md:min-h-11" data-testid="label-file" />
            {#if !pic && kept}<LabelIcon icon={kept} class="size-16" />{/if}
            {#if pic}
              <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
              <div
                tabindex="0"
                role="group"
                aria-label={t("label.cropAria")}
                onpointerdown={down}
                onpointermove={move}
                onpointerup={() => (drag = undefined)}
                onpointercancel={() => (drag = undefined)}
                onkeydown={key}
                onwheel={(e) => zoom(Math.min(4, Math.max(1, pic!.zoom - e.deltaY / 500)))}
                style={`width: ${VIEW}px; height: ${VIEW}px; touch-action: none`}
                class="relative mx-auto cursor-grab overflow-hidden rounded-md border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid="label-crop"
              >
                <img
                  alt=""
                  src={pic.url}
                  draggable={false}
                  class="pointer-events-none absolute top-0 left-0 max-w-none select-none"
                  style={`width: ${pic.w * scale}px; height: ${pic.h * scale}px; transform: translate(${pic.ox}px, ${pic.oy}px)`}
                />
              </div>
              <label class="flex items-center gap-2 text-sm">
                {t("label.zoom")}
                <input type="range" min={1} max={4} step={0.05} value={pic.zoom} oninput={(e) => zoom(Number(e.currentTarget.value))} class="min-w-0 flex-1 max-md:h-11" data-testid="label-zoom" />
              </label>
              <p class="text-muted-foreground text-xs">{t("label.cropHint")}</p>
            {/if}
          </div>
        {/if}
      </fieldset>
      {#if error}
        <p role="alert" class="text-destructive text-sm" data-testid="label-error">{error}</p>
      {/if}
    </form>
    <div class="flex flex-wrap justify-between gap-2 border-t px-4 py-3">
      <Button variant="ghost" type="button" disabled={busy || !label} onclick={reset} class="max-md:h-11" data-testid="label-reset">{t("label.reset")}</Button>
      <div class="flex gap-2">
        <Button variant="ghost" type="button" onclick={onClose} class="max-md:h-11" data-testid="label-cancel">{t("label.cancel")}</Button>
        <Button type="button" disabled={busy} onclick={submit} class="max-md:h-11" data-testid="label-save">{t("label.save")}</Button>
      </div>
    </div>
  </DialogPopup>
</DialogPortal>
