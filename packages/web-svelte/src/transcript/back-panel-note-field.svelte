<script lang="ts">
  import { BACK_NOTE_MAX, type BackMark } from "@claude-ui/protocol";
  import { t } from "@/lib/runes/i18n.svelte";
  import { INPUT } from "./panel-shared.ts";

  let { mark, save }: { mark: BackMark; save: (note: string) => Promise<unknown> } = $props();
  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let value = $state(mark.note ?? "");
  let saved = $state(false);
  // svelte-ignore state_referenced_locally
  let last = mark.note ?? "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  const commit = () => {
    if (value === last) return;
    last = value;
    void save(value).then(
      () => {
        saved = true;
        clearTimeout(timer);
        timer = setTimeout(() => (saved = false), 2000);
      },
      () => (last = mark.note ?? ""),
    );
  };
</script>

<div class="flex min-w-[12rem] flex-1 flex-col gap-1">
  <label for={id} class="font-[530] text-[11px] text-muted-foreground">
    {t("app.back.note")}
  </label>
  <input
    {id}
    type="text"
    maxlength={BACK_NOTE_MAX}
    bind:value
    placeholder={t("app.back.notePlaceholder")}
    aria-describedby={value.length >= 240 ? `${id}-n` : undefined}
    class={INPUT}
    onblur={commit}
    onkeydown={(e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      commit();
    }}
  />
  <div class="flex min-h-4 gap-2 text-[11px] text-muted-foreground">
    {#if value.length >= 240}<span id="{id}-n">{t("app.back.noteCount", { count: value.length })}</span>{/if}
    {#if saved}<span>{t("app.back.saved")}</span>{/if}
  </div>
</div>
