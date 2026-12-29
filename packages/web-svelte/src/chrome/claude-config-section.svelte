<script lang="ts">
  // Settings > Engines > Claude: the keys of Claude Code's own settings that have an effect here (`/config`), saved through the CLI.
  import { untrack } from "svelte";
  import type { EngineConfigKey, EngineConfigResult } from "@claude-ui/protocol";
  import type { Request, RequestError } from "@web/client.ts";
  import type { Key } from "@web/i18n.ts";
  import { isImeKey } from "@web/ime.ts";
  import Switch from "@/components/app/switch.svelte";
  import { Button } from "@/components/ui/button";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    /** The open project: its own settings (the output style) show only with one. */
    cwd?: string;
    request: <T>(m: Request) => Promise<T>;
  }
  let { cwd, request }: Props = $props();

  // A daemon (or Side) before the request shows no section.
  const UNSUPPORTED = ["unknown_type", "bad_request", "config_unsupported"];
  let load = $state.raw<{ state: "loading" | "hidden" } | { state: "ok"; keys: EngineConfigKey[] } | { state: "error"; message: string }>({ state: "loading" });
  let tries = $state(0);
  let saving = $state<string>();
  let errors = $state<Record<string, string>>({});
  // Text fields while typing; saved on Enter or blur.
  let draft = $state<Record<string, string>>({});

  const at = $derived(cwd);
  $effect(() => {
    const c = at;
    void tries;
    let live = true;
    load = { state: "loading" };
    errors = {};
    draft = {};
    untrack(() => request<EngineConfigResult>({ type: "engineConfig.get", ...(c && { cwd: c }) })).then(
      (r) => live && (load = { state: "ok", keys: r.keys ?? [] }),
      (e: RequestError) => live && (load = UNSUPPORTED.includes(e.code ?? "") ? { state: "hidden" } : { state: "error", message: e.message }),
    );
    return () => void (live = false);
  });
  const shown = $derived(load.state === "ok" ? load.keys.filter((k) => k.key !== "outputStyle" || cwd) : []);

  const drop = <T,>(o: Record<string, T>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
  async function save(key: string, value: string) {
    saving = key;
    errors = drop(errors, key);
    try {
      const r = await request<EngineConfigResult>({ type: "engineConfig.set", ...(cwd && { cwd }), key, value });
      load = { state: "ok", keys: r.keys ?? [] };
    } catch (e) {
      errors = { ...errors, [key]: (e as Error).message };
    } finally {
      // The field shows the stored value again, the old one after a refusal.
      draft = drop(draft, key);
      saving = undefined;
    }
  }
  const label = (key: string) => t(`settings.claudeConfig.${key}` as Key);
</script>

{#if load.state !== "hidden"}
  <section aria-labelledby="settings-claudeConfig" class="flex flex-col" data-testid="settings-claudeConfig">
    <h3 id="settings-claudeConfig" class="pb-1 font-medium text-[13px] text-muted-foreground">{t("settings.claudeConfig.title")}</h3>
    <p class="pb-1 text-muted-foreground text-xs">{t("settings.claudeConfig.help")}</p>
    {#if load.state === "loading"}
      <p class="text-muted-foreground text-sm">{t("settings.claudeConfig.loading")}</p>
    {:else if load.state === "error"}
      <p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]">{t("settings.claudeConfig.failed", { message: load.message })}</p>
      <Button variant="secondary" size="sm" class="self-start max-md:h-11" onclick={() => tries++}>{t("app.memory.retry")}</Button>
    {:else}
      {#each shown as k (k.key)}
        {@const id = `claude-config-${k.key}`}
        {@const busy = saving !== undefined}
        {@const described = [k.overridden && `${id}-overridden`, k.key === "language" && `${id}-hint`, errors[k.key] && `${id}-error`].filter(Boolean).join(" ") || undefined}
        <div class="border-t py-2" data-testid={id}>
          <div class="flex items-center gap-3 max-md:min-h-11">
            <label for="{id}-control" class="min-w-0 flex-1 text-sm">{label(k.key)}</label>
            {#if k.kind === "toggle"}
              <Switch on={k.value === true} label={label(k.key)} held={busy} saving={saving === k.key} describedBy={described} testId="{id}-control" onToggle={(on) => void save(k.key, String(on))} />
            {:else if k.kind === "select"}
              <Select items={(k.options ?? []).map((o) => ({ value: o, label: o }))} bind:value={() => (k.value === undefined ? "" : String(k.value)), () => {}} disabled={busy} onValueChange={(v) => v && v !== String(k.value) && void save(k.key, v)}>
                <SelectTrigger id="{id}-control" aria-label={label(k.key)} aria-describedby={described} data-testid="{id}-control" class="w-44 max-md:w-36 max-md:data-[size=default]:h-11">
                  <SelectValue>{#snippet children(v)}{v || t("settings.claudeConfig.unknown")}{/snippet}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {#each k.options ?? [] as o (o)}<SelectItem value={o} label={o} data-testid="{id}-{o}">{o}</SelectItem>{/each}
                </SelectContent>
              </Select>
            {:else}
              <input
                id="{id}-control"
                type="text"
                spellcheck={false}
                autocapitalize="off"
                autocomplete="off"
                disabled={busy}
                aria-describedby={described}
                placeholder={k.value === undefined ? t("settings.claudeConfig.notSet") : undefined}
                value={draft[k.key] ?? String(k.value ?? "")}
                oninput={(e) => (draft = { ...draft, [k.key]: e.currentTarget.value })}
                onblur={() => {
                  // The CLI removes the reply language with `default`: an emptied field sends that.
                  const typed = draft[k.key]?.trim();
                  const v = typed === "" && k.key === "language" && k.value !== undefined ? "default" : typed;
                  if (v && v !== String(k.value ?? "")) void save(k.key, v);
                  else draft = drop(draft, k.key);
                }}
                onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
                class="h-8 w-44 min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:w-36"
                data-testid="{id}-control"
              />
            {/if}
          </div>
          {#if k.key === "language"}<p id="{id}-hint" class="text-muted-foreground text-xs">{t("settings.claudeConfig.languageHint")}</p>{/if}
          {#if k.overridden}<p id="{id}-overridden" class="text-muted-foreground text-xs">{t("settings.claudeConfig.overridden")}</p>{/if}
          {#if errors[k.key]}<p id="{id}-error" role="alert" class="text-destructive text-xs [overflow-wrap:anywhere]">{t("settings.claudeConfig.saveFailed", { message: errors[k.key]! })}</p>{/if}
        </div>
      {/each}
    {/if}
  </section>
{/if}
