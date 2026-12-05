<script lang="ts">
  // Clone: the repository URL, above the Side chooser.
  import { t } from "@/lib/runes/i18n.svelte";
  import { FIELD } from "./open-project.types.ts";
  import type { ProjectFormState } from "./open-project-form.svelte.ts";

  let { form }: { form: ProjectFormState } = $props();
  const bad = $derived(form.touched.url && !form.url.trim());
</script>

<div class="px-3 pb-2">
  <label class="flex flex-col gap-1 text-muted-foreground text-xs">
    {t("sidebar.op.urlLabel")}
    <input
      bind:this={form.urlRef}
      type="text"
      inputmode="url"
      autocomplete="off"
      autocapitalize="none"
      spellcheck={false}
      value={form.url}
      readonly={form.running}
      oninput={(e) => (form.url = e.currentTarget.value)}
      onblur={() => form.touch("url")}
      placeholder={t("sidebar.op.urlPlaceholder")}
      aria-invalid={bad || undefined}
      aria-describedby={bad ? "clone-url-error" : undefined}
      class={FIELD}
      data-testid="clone-url"
    />
  </label>
  {#if bad}
    <p id="clone-url-error" class="mt-1 text-destructive text-xs">{t("sidebar.op.urlRequired")}</p>
  {/if}
</div>
