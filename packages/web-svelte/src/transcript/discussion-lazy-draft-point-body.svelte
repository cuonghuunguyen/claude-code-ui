<script lang="ts">
  import { Button } from "@/components/ui/button";
  import { RING } from "@web/ring.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import Spin from "./outcome-popover-spin.svelte";
  import { BTN } from "./panel-shared.ts";

  interface Props {
    onSend: (text: string) => Promise<unknown>;
    /** The text typed before (kept across a replaced popup). */
    initial?: string;
    onText?: (text: string) => void;
  }

  /** The body of a draft Point popup: the first question; sending creates the Point. */
  let { onSend, initial = "", onText }: Props = $props();
  // svelte-ignore state_referenced_locally
  let text = $state(initial);
  let busy = $state(false);
  let err = $state<string>();
  let ref = $state<HTMLTextAreaElement>();
  $effect(() => void ref?.focus());

  const send = () => {
    if (!text.trim() || busy) return;
    busy = true;
    err = undefined;
    onSend(text).catch((e: Error) => ((err = e.message), (busy = false)));
  };
</script>

<div class="flex flex-1 flex-col gap-3 p-3">
  <p class="text-[13px] text-muted-foreground">{t("app.discussion.draftHint")}</p>
  <textarea
    bind:this={ref}
    aria-label={t("app.discussion.draftLabel")}
    placeholder={t("app.discussion.draftPlaceholder")}
    value={text}
    rows={4}
    class="w-full resize-y rounded-md border-[0.5px] border-border bg-background p-2 text-base text-foreground outline-none {RING}"
    oninput={(e) => {
      text = e.currentTarget.value;
      onText?.(text);
    }}
    onkeydown={(e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
      }
    }}
  ></textarea>
  {#if err}
    <p role="alert" class="text-[13px] text-destructive [overflow-wrap:anywhere]">
      {err}
    </p>
  {/if}
  <Button class="self-end {BTN}" disabled={!text.trim() || busy} onclick={send}>
    {#if busy}<Spin />{/if}
    {t("app.discussion.send")}
  </Button>
</div>
