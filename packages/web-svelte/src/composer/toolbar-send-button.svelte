<script lang="ts">
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import ListPlusIcon from "@lucide/svelte/icons/list-plus";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import MessageCircleQuestionIcon from "@lucide/svelte/icons/message-circle-question";
  import SquareIcon from "@lucide/svelte/icons/square";
  import WifiOffIcon from "@lucide/svelte/icons/wifi-off";
  import { mergeProps } from "bits-ui";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import type { SendMode } from "@web/send-mode.ts";
  import { SEND_BASE, sendHint } from "@web/toolbar-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { SessionEngineContext } from "@/lib/context";
  import { sendIcon } from "@/components/app/slots-runes.svelte";
  import SlotImage from "@/components/app/slots-slot-image.svelte";
  import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
  import type { SendState } from "./toolbar.types.ts";

  /** OpenCode send/stop button plus the session state: spinner while running, warning color while Claude waits for an answer. */
  interface Props {
    steering?: boolean;
    state: SendState;
    hasInput: boolean;
    onSend: () => void;
    onQueue?: () => void;
    sendMode?: SendMode;
    shell?: boolean;
    onStop: () => void;
    onFocusLost: () => void;
  }

  let { steering = true, state: sendState, hasInput, onSend, onQueue, sendMode = "steer", shell, onStop, onFocusLost }: Props = $props();
  const engineRef = SessionEngineContext.get();
  const icon = sendIcon();
  let ref: HTMLButtonElement | null = $state(null);
  const disabled = $derived(sendState === "disconnected" || (sendState === "idle" && !hasInput));

  // Chrome blurs a focused button the moment it is disabled: the focusout (no relatedTarget) hands the focus back to the prompt box.
  $effect(() => {
    const b = ref;
    if (!b) return;
    const out = (e: FocusEvent) => b.disabled && !e.relatedTarget && queueMicrotask(() => onFocusLost());
    b.addEventListener("focusout", out);
    return () => b.removeEventListener("focusout", out);
  });
  // Firefox and jsdom keep focus on the disabled button.
  $effect(() => {
    if (disabled && document.activeElement === ref) onFocusLost();
  });

  const busy = $derived(sendState === "running" || sendState === "needs_input");
  const steer = $derived(busy && hasInput);
  // The Stop label names the session's Engine (GH-1102).
  const engine = $derived(ENGINE_NAME[engineRef.current]);
  // Steering and queueing are both the "send" while busy; queue only when the box can queue and the setting says so.
  const queue = $derived(steer && !!onQueue && sendMode === "queue");
  const verb = $derived(queue ? t("app.toolbar.queue") : t("app.toolbar.steer"));
  const labelKey = $derived<[string, string]>(
    sendState === "disconnected"
      ? [t("app.toolbar.disconnected"), ""]
      : sendState === "idle"
        ? [t("app.toolbar.send"), " (Enter)"]
        : [t(sendState === "running" ? "app.toolbar.working" : "app.toolbar.needsInput", { engine, action: steer ? verb : t("app.toolbar.stop") }), steer ? " (Enter)" : " (Esc)"],
  );
  const label = $derived(labelKey[0]);
  const key = $derived(labelKey[1]);
  const Icon = $derived(sendState === "disconnected" ? WifiOffIcon : busy && !steer ? SquareIcon : queue ? ListPlusIcon : ArrowUpIcon);
  // The hint above the button: Enter does the setting's mode, Alt+Enter the other (only when the box can queue).
  const hint = $derived(sendHint({ steer, canQueue: !!onQueue && steering, queue, shell }));
</script>

<!-- Steering or queueing: the send button is that action, so Stop (Esc, which a phone has not) gets its own button (GH-165). -->
{#if steer}
  <button type="button" aria-label={t("app.toolbar.stop")} title={t("app.toolbar.stopKey")} data-testid="toolbar-stop" class="{SEND_BASE} bg-secondary text-secondary-foreground" onclick={onStop}>
    <SquareIcon aria-hidden="true" class="size-2.5 fill-current" />
  </button>
{/if}
<!-- One tree whether or not there is a hint: the button must stay mounted (its focus handling holds the element). -->
<TooltipProvider>
  <Tooltip disabled={!hint}>
    <TooltipTrigger>
      {#snippet child({ props })}
        <button
          {...mergeProps(props, {
            type: "button" as const,
            "aria-label": label,
            title: hint ? undefined : label + key,
            "data-state": sendState,
            "data-testid": busy && !steer ? "toolbar-stop" : "send",
            "data-part": busy && !steer ? undefined : "send",
            disabled,
            class: `${SEND_BASE} ${sendState === "needs_input" ? "bg-warning text-background motion-safe:animate-pulse" : "bg-send text-primary-foreground"}`,
            onclick: queue ? onQueue : steer || sendState === "idle" ? onSend : onStop,
          })}
          bind:this={ref}
        >
          {#if sendState === "running"}
            <LoaderCircleIcon aria-hidden="true" class="absolute size-5.5 animate-spin opacity-60 motion-reduce:animate-none pointer-coarse:size-8" />
          {/if}
          {#if sendState === "needs_input" && !steer}
            <MessageCircleQuestionIcon aria-hidden="true" class="size-4" />
          {:else if Icon === ArrowUpIcon && icon.current}
            <SlotImage url={icon.current} class="size-4" />
          {:else}
            <Icon aria-hidden="true" class={Icon === SquareIcon ? "size-2.5 fill-current" : sendState === "running" ? "size-3" : "size-4"} />
          {/if}
        </button>
      {/snippet}
    </TooltipTrigger>
    <TooltipContent side="top" data-testid="send-hint">{hint}</TooltipContent>
  </Tooltip>
</TooltipProvider>
