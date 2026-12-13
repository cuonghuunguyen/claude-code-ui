<script lang="ts">
  // Ask aside while a permission or question panel replaces the prompt box (docs/spec.md "Aside"): a one-line question input.
  import { untrack } from "svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    onAside: (question: string) => Promise<unknown>;
    /** Text the app put in the prompt box (palette Ask aside: `/btw `); taken here while no prompt box is mounted. */
    insert?: string;
    onInserted: () => void;
  }

  let { onAside, insert, onInserted }: Props = $props();
  let open = $state(false);
  let text = $state("");
  let error = $state<string>();
  let input = $state<HTMLInputElement>();

  $effect(() => {
    if (!insert || !/^\/btw(\s|$)/.test(insert)) return;
    const value = insert.replace(/^\/btw\s*/, "");
    untrack(() => {
      text = value;
      open = true;
      onInserted();
    });
  });
  $effect(() => void (open && input?.focus()));

  const submit = () => {
    const q = text.trim();
    if (!q) return void (error = t("session.asideAsk.empty"));
    error = undefined;
    onAside(q).then(
      () => ((open = false), (text = "")),
      (e: Error) => (error = t("session.asideAsk.failed", { message: e.message })),
    );
  };
</script>

{#if !open}
  <div class="flex px-1 pb-1">
    <Button type="button" variant="ghost" size="sm" class="max-md:h-11" data-testid="aside-ask-open" onclick={() => (open = true)}>
      {t("session.asideAsk.open")}
    </Button>
  </div>
{:else}
  <form
    class="flex flex-col gap-1 px-1 pb-1"
    data-testid="aside-ask"
    onsubmit={(e) => {
      e.preventDefault();
      submit();
    }}
  >
    <div class="flex gap-2">
      <input
        bind:this={input}
        aria-label={t("session.asideAsk.label")}
        placeholder={t("session.asideAsk.placeholder")}
        class="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-sm max-md:h-11"
        bind:value={text}
        onkeydown={(e) => e.key === "Escape" && (e.stopPropagation(), (open = false))}
      />
      <Button type="submit" size="sm" class="max-md:h-11">
        {t("session.asideAsk.submit")}
      </Button>
    </div>
    {#if error}
      <p role="alert" class="text-destructive text-xs">{error}</p>
    {/if}
  </form>
{/if}
