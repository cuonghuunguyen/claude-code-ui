<script lang="ts">
  import { parsePairing, storeToken } from "@web/pairing.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  let { reload = () => location.reload() }: { reload?: () => void } = $props();

  let text = $state("");
  let error = $state<string>();
  let busy = $state(false);
  let input = $state<HTMLInputElement>();
  const id = $props.id();
  // The card only renders for an unpaired browser, so taking the focus here is what the person came to do.
  $effect(() => input?.focus());

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    const token = parsePairing(text);
    if (!token) return (error = t("pairing.invalid"));
    busy = true;
    error = undefined;
    try {
      const r = await fetch("/auth", { headers: { authorization: `Bearer ${token}` } });
      if (r.status === 204) {
        storeToken(token);
        text = "";
        return reload();
      }
      error = t("pairing.rejected");
    } catch {
      error = t("pairing.unreachable");
    } finally {
      busy = false;
    }
  };
</script>

<div class="m-auto flex w-full max-w-sm flex-col gap-3 p-4 text-center" data-testid="pairing-needed">
  <p>{t("pairing.notPaired")}</p>
  <p class="text-sm text-muted-foreground">{t("pairing.paste")}</p>
  <form onsubmit={submit} class="flex flex-col gap-2 text-left" data-testid="pairing-form">
    <label for={id} class="text-sm font-medium">{t("pairing.label")}</label>
    <input
      bind:this={input}
      {id}
      type="text"
      value={text}
      oninput={(e) => ((text = e.currentTarget.value), (error = undefined))}
      autocomplete="off"
      autocapitalize="off"
      autocorrect="off"
      spellcheck={false}
      inputmode="url"
      aria-invalid={error !== undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      class="h-11 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9 sm:text-sm"
      data-testid="pairing-input"
    />
    {#if error}
      <p id={`${id}-error`} role="alert" class="text-sm text-destructive" data-testid="pairing-error">{error}</p>
    {/if}
    <Button type="submit" disabled={busy} class="h-11 sm:h-8" data-testid="pairing-submit">{t("pairing.submit")}</Button>
  </form>
</div>
