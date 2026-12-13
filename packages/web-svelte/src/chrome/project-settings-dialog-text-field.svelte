<script lang="ts">
  import { isImeKey } from "@web/ime.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Ids, Ui } from "./project-settings-dialog.types.ts";

  /** Text field: empty = unset; the global value is the placeholder. Saved on Enter or blur. */
  type Props = { ui: Ui; id: string; value: string | undefined; globalValue: string; onSave: (v: string | undefined) => Promise<boolean>; p: Ids };
  let { ui, id, value, globalValue, onSave, p }: Props = $props();

  const INPUT = "h-8 min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  // Text fields show "Global (<value>)" as placeholder: a URL or template needs more than a select.
  const TEXT_CONTROL = "w-72 max-md:w-full";

  let text = $state<string>();
  // A refused value stays in the input next to the daemon's message, so the user can correct it instead of retyping.
  const placeholder = $derived(t("projectSettings.globalValue", { value: globalValue || t("projectSettings.none") }));
  // The kept text goes when its message does (another field's save took the error away): the input then shows what is saved.
  const mine = $derived(ui.error?.id === id);
  let was = false;
  $effect(() => {
    const now = mine;
    if (was && !now) text = undefined;
    was = now;
  });
  const commit = async () => {
    if (text === undefined) return;
    const next = text.trim();
    if (next === (value ?? "") || (await onSave(next || undefined))) text = undefined;
  };
</script>

<input
  type="text"
  aria-labelledby={p.labelId}
  aria-describedby={p.describedBy}
  spellcheck={false}
  autocapitalize="off"
  autocomplete="off"
  value={text ?? value ?? ""}
  {placeholder}
  disabled={ui.busy}
  oninput={(e) => (text = e.currentTarget.value)}
  onblur={() => void commit()}
  onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), void commit())}
  title={placeholder}
  class={`${INPUT} ${TEXT_CONTROL}`}
  data-testid={`${id}-input`}
/>
