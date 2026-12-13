<script lang="ts">
  import { tick } from "svelte";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { BackMark } from "@claude-ui/protocol";
  import { formatInterval, parseInterval } from "@web/back-marks.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import Spin from "./outcome-popover-spin.svelte";
  import Snooze from "./back-panel-snooze.svelte";
  import { BTN, INPUT, clock } from "./panel-shared.ts";

  let { mark, save }: { mark: BackMark; save: (ms: number | null) => Promise<unknown> } = $props();
  const id = $props.id();
  let input = $state<HTMLInputElement>();
  let text = $state("");
  let err = $state<"format" | "min" | "max">();
  let busy = $state(false);
  let editing = $state(false);
  let row = $state<HTMLDivElement>();
  const fired = $derived(mark.remindedAt !== undefined);
  const armed = $derived(mark.remindAt !== undefined && !fired);

  const apply = async (ms: number | null) => {
    busy = true;
    try {
      await save(ms);
      editing = false;
      text = "";
      // The input row is replaced by the state line: focus goes to the row, never lost to the body.
      void tick().then(() => row?.focus());
    } catch {
      // The panel shows the request's error.
    } finally {
      busy = false;
    }
  };
  const submit = () => {
    const r = parseInterval(text);
    if ("error" in r) {
      err = r.error;
      input?.focus();
      return;
    }
    void apply(r.ms);
  };
  const showInput = $derived(!armed && !fired ? true : editing);
  const interval = $derived(mark.remindMs ? formatInterval(mark.remindMs) : "");
</script>

<div class="flex min-w-[12rem] flex-1 flex-col gap-1">
  <label for={id} class="font-[530] text-[11px] text-muted-foreground">
    {t("app.back.remindIn")}
  </label>
  {#if showInput}
    <div class="flex items-center gap-2">
      <input
        bind:this={input}
        {id}
        type="text"
        autocomplete="off"
        spellcheck={false}
        bind:value={text}
        placeholder="30m"
        aria-invalid={err ? true : undefined}
        aria-describedby="{id}-h{err ? ` ${id}-e` : ''}"
        class="{INPUT} w-[9ch] min-w-24"
        oninput={() => (err = undefined)}
        onkeydown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          submit();
        }}
      />
      <Button variant="secondary" size="sm" class={BTN} disabled={busy} onclick={submit}>
        {#if busy}<Spin />{/if}
        {t("app.back.set")}
      </Button>
    </div>
    <p id="{id}-h" class="text-[11px] text-muted-foreground">
      {t("app.back.remindHelp")}
    </p>
    {#if err}
      <p id="{id}-e" role="alert" class="flex items-center gap-1.5 text-[13px] text-destructive">
        <TriangleAlertIcon aria-hidden="true" class="size-4 shrink-0" />
        {t(err === "format" ? "app.back.errFormat" : err === "min" ? "app.back.errMin" : "app.back.errMax")}
      </p>
    {/if}
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div bind:this={row} {id} tabindex={-1} class="flex flex-wrap items-center gap-2 outline-none max-md:gap-2">
      <span class="text-[13px]">{fired ? t("app.back.reminded", { time: clock(mark.remindedAt!) }) : t("app.back.reminds", { time: clock(mark.remindAt!), interval })}</span>
      {#if fired}
        <Snooze {mark} {busy} {apply} />
        <Button variant="ghost" size="sm" class={BTN} aria-label={t("app.back.dismissLabel")} disabled={busy} onclick={() => void apply(null)}>
          {t("app.back.dismiss")}
        </Button>
      {:else}
        <Button
          variant="secondary"
          size="sm"
          class={BTN}
          onclick={() => {
            text = interval;
            editing = true;
            setTimeout(() => input?.focus());
          }}
        >
          {t("app.back.change")}
        </Button>
        <Button variant="ghost" size="sm" class={BTN} aria-label={t("app.back.clear")} disabled={busy} onclick={() => void apply(null)}>
          {t("app.back.clear")}
        </Button>
      {/if}
    </div>
  {/if}
</div>
