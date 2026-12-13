<script lang="ts">
  import type { Settings, SettingsResult } from "@claude-ui/protocol";
  import type { Request, RequestError } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  type Key = keyof Settings["editor"];
  type Props = {
    editor: Settings["editor"];
    saving: boolean;
    request: <T>(m: Request) => Promise<T>;
    onResult: (r: SettingsResult) => void;
    /** A failure that is not about the typed value (network, older daemon). */
    onError: (message: string) => void;
    /** The browser is not on the daemon machine: the daemon refuses a change (`not_local`), so the fields only show the values. */
    readOnly?: boolean;
  };
  let { editor, saving, request, onResult, onError, readOnly }: Props = $props();

  const INPUT = "h-8 w-full min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base";
  const ROW = "flex flex-col gap-1 border-t py-2";

  let draft = $state<Partial<Record<Key, string>>>({});
  let busy = $state(false);
  let bad = $state<Partial<Record<Key, string>>>({});
  const drop = <T extends object>(o: T, k: Key): T => {
    const { [k]: _, ...rest } = o as Record<string, unknown>;
    return rest as T;
  };

  const commit = async (k: Key) => {
    const v = draft[k]?.trim();
    if (v === undefined) return;
    const done = () => (draft = drop(draft, k));
    if (v === editor[k]) return done();
    busy = true;
    try {
      onResult(await request<SettingsResult>({ type: "settings.set", patch: { editor: { [k]: v } } }));
      bad = drop(bad, k);
      done();
    } catch (e) {
      const { code, message } = e as RequestError;
      if (code === "bad_settings") bad = { ...bad, [k]: message };
      else if (code === "not_local") bad = { ...bad, [k]: t("settings.openApp.notLocal") };
      else onError(message);
    } finally {
      busy = false;
    }
  };
</script>

{#snippet field(k: Key, o: { mono?: boolean })}
  {@const id = `settings-openapp-${k}`}
  <label class={ROW}>
    <span class="text-sm">{t(`settings.openApp.${k}`)}</span>
    <input
      type="text"
      value={draft[k] ?? editor[k]}
      placeholder={t(`settings.openApp.${k}Placeholder`)}
      oninput={(e) => ((draft = { ...draft, [k]: e.currentTarget.value }), (bad = drop(bad, k)))}
      onblur={() => void commit(k)}
      onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
      disabled={saving || busy || readOnly}
      spellcheck={false}
      autocapitalize="off"
      autocorrect="off"
      autocomplete="off"
      aria-invalid={bad[k] ? true : undefined}
      aria-describedby={bad[k] ? `${id}-hint ${id}-error` : `${id}-hint`}
      class={`${INPUT}${o.mono ? " font-mono" : ""}`}
      data-testid={id}
    />
    <span id={`${id}-hint`} class="text-muted-foreground text-xs">{t(`settings.openApp.${k}Hint`)}</span>
    {#if bad[k]}
      <span id={`${id}-error`} role="alert" class="text-destructive text-xs" data-testid={`${id}-error`}>{bad[k]}</span>
    {/if}
  </label>
{/snippet}

<section aria-labelledby="settings-openapp" class="flex flex-col" data-testid="settings-openapp">
  <h3 id="settings-openapp" class="pb-1 font-medium text-[13px] text-muted-foreground">{t("settings.openApp.title")}</h3>
  {#if readOnly}
    <p class="pb-1 text-muted-foreground text-xs" data-testid="settings-openapp-readonly">{t("settings.openApp.readOnly")}</p>
  {/if}
  {@render field("command", { mono: true })}
  {@render field("name", {})}
</section>
