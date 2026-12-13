<script lang="ts" module>
  /** Surface of a toast (Toast, UpdateToast, StaleToast, the notification card); the ToastRegion places it. */
  export const TOAST_CARD = "pointer-events-auto rounded-lg bg-card p-3 text-foreground shadow-floating ring-[0.5px] ring-foreground/15";
</script>

<script lang="ts">
  // One toast like OpenCode's toast-v2 in the corner region: bottom right (32px / 48px), 320px wide, 12px padding, radius 8, floating shadow, gone after 5 s.
  // At 600px and below it is full width (16px offsets). It slides in and out (280ms transform, 160ms opacity; none under reduced motion).
  import XIcon from "@lucide/svelte/icons/x";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    message: string;
    /** A text button after the message (Undo); it runs, then the toast goes. */
    action?: { label: string; onClick: () => void };
    onClose: () => void;
    /** 44 px buttons below `md` also for a mouse (a toast a narrow desktop window can show, like the key tip), not only for a coarse pointer. */
    bigTargets?: boolean;
    /** No `role="status"`: the owner announces the message through its own live region that exists before the text. */
    silent?: boolean;
  };
  let { message, action, onClose, bigTargets, silent }: Props = $props();

  let open = $state(false);
  let hover = $state(false);
  let focused = $state(false);
  let exit: ReturnType<typeof setTimeout> | undefined;
  let leaving = false;
  // A toast that is replaced while it leaves must not close its successor.
  $effect(() => () => clearTimeout(exit));
  // Out: wait for the exit transition (none under reduced motion) before the owner drops the toast.
  const close = () => {
    leaving = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return onClose();
    open = false;
    exit = setTimeout(onClose, 280);
  };
  const held = $derived(hover || focused);
  // The 5 s run only while the pointer and the focus are elsewhere (WCAG 2.2.1): a keyboard user can reach Undo, a pointer can rest on it.
  $effect(() => {
    void message;
    const hold = held;
    // Leaving for good: a pointer or focus change during the exit must not slide it back in.
    if (leaving) return;
    const show = setTimeout(() => (open = true), 16);
    const hide = hold ? undefined : setTimeout(close, 5000);
    return () => (clearTimeout(show), clearTimeout(hide));
  });
</script>

<div
  role={silent ? undefined : "status"}
  data-testid="toast"
  data-state={open ? "open" : "closed"}
  onpointerenter={() => (hover = true)}
  onpointerleave={() => (hover = false)}
  onfocusin={() => (focused = true)}
  onfocusout={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && (focused = false)}
  class="{TOAST_CARD} grid grid-cols-[minmax(0,1fr)_20px] gap-3 transition-[transform,opacity] duration-[280ms,160ms] ease-[cubic-bezier(0.2,0,0,1),ease-out] data-[state=closed]:translate-y-4 data-[state=closed]:opacity-0 motion-reduce:transition-none"
>
  <div class="flex min-w-0 flex-wrap items-center gap-x-3">
    <p class="min-w-0 break-words text-[13px] leading-5 font-medium tracking-[-0.04px]">{message}</p>
    {#if action}
      <button
        type="button"
        onclick={() => (action.onClick(), close())}
        class="cursor-pointer rounded-sm px-1 text-[13px] leading-5 font-medium text-info outline-none hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:min-h-11{bigTargets ? ' max-md:min-h-11 max-md:min-w-11' : ''}"
      >
        {action.label}
      </button>
    {/if}
  </div>
  <button
    type="button"
    aria-label={t("app.toast.dismiss")}
    onclick={close}
    class="flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:-m-3 pointer-coarse:size-11{bigTargets ? ' max-md:-m-3 max-md:size-11' : ''}"
  >
    <XIcon class="size-4" />
  </button>
</div>
