<script lang="ts">
  import { jiraIsCloud, jiraUrlProblem, MY_OPEN_JQL, type Settings, type SettingsPatch, type SettingsResult } from "@claude-ui/protocol";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import type { Request } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import SettingsAdvanced from "./settings-advanced.svelte";

  type Props = {
    jira: Settings["jira"];
    tokenSet: boolean;
    /** An old-format token was cleared by a security update; shown until a token is saved. */
    tokenReset?: boolean;
    saving: boolean;
    save: (patch: SettingsPatch, field?: string) => Promise<void>;
    request: <T>(m: Request) => Promise<T>;
    /** After a token change: the dialog takes the reply (settings and `jiraToken`). */
    onResult: (r: SettingsResult) => void;
    onError: (message: string) => void;
  };
  let { jira, tokenSet, tokenReset, saving, save, request, onResult, onError }: Props = $props();

  type K = "url" | "email" | "template" | "jql";
  const INPUT = "h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  const ROW = "flex flex-col gap-1 border-t py-2";

  let draft = $state<Partial<Record<K, string>>>({});
  let replacing = $state(false);
  let token = $state("");
  let busy = $state(false);
  let test = $state<{ ok: boolean; text: string }>();
  const cloud = $derived(jiraIsCloud(draft.url ?? jira.url));

  const commit = (k: K) => {
    const v = draft[k];
    if (v === undefined) return;
    test = undefined;
    void save({ jira: { [k]: v.trim() } }).then(() => {
      const { [k]: _, ...rest } = draft;
      draft = rest;
    });
  };
  const setTokenTo = async (value: string | null) => {
    busy = true;
    test = undefined;
    try {
      onResult(await request<SettingsResult>({ type: "jira.token", token: value }));
      replacing = false;
      token = "";
    } catch (e) {
      onError((e as Error).message);
    } finally {
      busy = false;
    }
  };
  const testConnection = async () => {
    busy = true;
    test = undefined;
    try {
      const r = await request<{ user: string }>({ type: "jira.test" });
      test = { ok: true, text: t("jira.connectedAs", { user: r.user }) };
    } catch (e) {
      test = { ok: false, text: (e as Error).message };
    } finally {
      busy = false;
    }
  };
</script>

{#snippet field(k: K, label: string, hint: string, o: { type?: string; placeholder?: string } = {})}
  <label class={ROW}>
    <span class="text-sm">{label}</span>
    <input
      type={o.type ?? "text"}
      value={draft[k] ?? jira[k] ?? ""}
      placeholder={o.placeholder}
      oninput={(e) => (draft = { ...draft, [k]: e.currentTarget.value })}
      onblur={() => commit(k)}
      onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), e.currentTarget.blur())}
      disabled={saving}
      class={INPUT}
      aria-describedby={`settings-jira-${k}-hint`}
      data-testid={`settings-jira-${k}`}
    />
    <span id={`settings-jira-${k}-hint`} class="text-muted-foreground text-xs">{hint}</span>
    {#if k === "url" && jiraUrlProblem(jira.url)}
      <span role="alert" class="text-destructive text-xs" data-testid="settings-jira-url-error">{t("common.jira.httpsRule")}</span>
    {/if}
  </label>
{/snippet}

<section aria-labelledby="settings-jira" class="flex flex-col" data-testid="settings-jira">
  <h3 id="settings-jira" class="pb-1 font-medium text-[13px] text-muted-foreground">Jira</h3>
  {@render field("url", t("jira.url"), t("jira.urlHint"), { type: "url", placeholder: "https://acme.atlassian.net" })}
  {#if cloud}{@render field("email", t("jira.email"), t("jira.emailHint"), { type: "email" })}{/if}
  <div class={ROW}>
    <span id="settings-jira-token-label" class="text-sm">{cloud ? t("jira.apiToken") : t("jira.pat")}</span>
    {#if tokenSet && !replacing}
      <div class="flex flex-wrap items-center gap-2">
        <span class="flex-1 text-sm" data-testid="settings-jira-token-set">{t("jira.tokenSet")}</span>
        <Button variant="outline" size="sm" class="cursor-pointer max-md:h-11" disabled={busy} onclick={() => (replacing = true)} data-testid="settings-jira-token-replace">{t("jira.replace")}</Button>
        <Button variant="destructive" size="sm" class="cursor-pointer max-md:h-11" disabled={busy} onclick={() => void setTokenTo(null)} data-testid="settings-jira-token-clear">{t("jira.clear")}</Button>
      </div>
    {:else}
      <div class="flex items-center gap-2">
        <input
          type="password"
          autocomplete="off"
          bind:value={token}
          onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && token.trim() && void setTokenTo(token.trim())}
          aria-labelledby="settings-jira-token-label"
          aria-describedby="settings-jira-token-hint"
          class={INPUT}
          data-testid="settings-jira-token"
        />
        <Button size="sm" class="cursor-pointer max-md:h-11" disabled={busy || !token.trim()} onclick={() => void setTokenTo(token.trim())} data-testid="settings-jira-token-save">{t("jira.save")}</Button>
        {#if replacing}
          <Button variant="ghost" size="sm" class="cursor-pointer max-md:h-11" onclick={() => ((replacing = false), (token = ""))} data-testid="settings-jira-token-cancel">{t("jira.cancel")}</Button>
        {/if}
      </div>
    {/if}
    {#if tokenReset && !tokenSet}
      <span role="status" class="text-xs" data-testid="settings-jira-token-reset">{t("jira.tokenReset")}</span>
    {/if}
    <span id="settings-jira-token-hint" class="text-muted-foreground text-xs">{t("jira.tokenHint", { create: cloud ? t("jira.createCloud") : t("jira.createServer") })}</span>
  </div>
  <div class="flex flex-wrap items-center gap-2 border-t py-2">
    <Button variant="outline" size="sm" class="cursor-pointer max-md:h-11" disabled={busy || !jira.url || !tokenSet} onclick={() => void testConnection()} data-testid="settings-jira-test">
      {#if busy}<LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />{/if}
      {t("jira.test")}
    </Button>
    {#if test}
      <span role={test.ok ? "status" : "alert"} class={`min-w-0 flex-1 text-sm ${test.ok ? "" : "text-destructive"}`} data-testid="settings-jira-test-result">{test.text}</span>
    {/if}
  </div>
  <SettingsAdvanced id="jira" count={2}>
    {@render field("template", t("jira.template"), t("jira.templateHint"))}
    {@render field("jql", t("jira.jql"), t("jira.jqlHint"), { placeholder: MY_OPEN_JQL })}
  </SettingsAdvanced>
</section>
