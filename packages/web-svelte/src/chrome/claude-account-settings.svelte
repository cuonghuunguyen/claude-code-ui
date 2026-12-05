<script lang="ts">
  import type { ClaudeAccountInfo, SettingsResult } from "@claude-ui/protocol";
  import CheckIcon from "@lucide/svelte/icons/check";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import type { Request, RequestError } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  type Props = {
    active: string;
    accounts: ClaudeAccountInfo[];
    envToken: boolean;
    request: <T>(msg: Request) => Promise<T>;
    onResult: (r: SettingsResult) => void;
    onError: (m: string) => void;
    onLogin: () => void;
  };
  let { active, accounts, envToken, request, onResult, onError, onLogin }: Props = $props();

  const INPUT = "h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
  const ROW = "flex items-center gap-2 border-t py-1 max-md:min-h-11";
  const btn = "cursor-pointer max-md:h-11";

  let name = $state("");
  let token = $state("");
  let busy = $state(false);
  // Test results live here only: gone when Settings closes, never stored or broadcast.
  let tests = $state<Record<string, { busy: true } | { ok: boolean; text: string }>>({});
  const test = async (id: string) => {
    tests = { ...tests, [id]: { busy: true } };
    let r: { ok: boolean; text: string };
    try {
      await request({ type: "claude.account.test", id });
      r = { ok: true, text: t("settings.account.testOk") };
    } catch (e) {
      const { message, code } = e as RequestError;
      r = { ok: false, text: code === "claude_auth" ? t("settings.account.testRefused", { message }) : message };
    }
    tests = { ...tests, [id]: r };
  };
  const run = async (msg: Request, done?: () => void) => {
    busy = true;
    try {
      onResult(await request<SettingsResult>(msg));
      done?.();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      busy = false;
    }
  };
  const pick = (id: string) => void run({ type: "settings.set", patch: { claude: { account: id } } });
  const choices = $derived([...(envToken ? [{ id: "", name: t("app.plan.accountDefault") }] : []), { id: "cli", name: t("app.plan.accountCli") }, ...accounts]);
  const add = () => name.trim() && token.trim() && void run({ type: "claude.account.add", name: name.trim(), token: token.trim() }, () => ((name = ""), (token = "")));
  const isBusy = (id: string) => !!tests[id] && "busy" in tests[id];
</script>

<section aria-labelledby="settings-account" class="flex flex-col" data-testid="settings-account">
  <h3 id="settings-account" class="pb-1 font-medium text-[13px] text-muted-foreground">{t("settings.account.title")}</h3>
  <div role="radiogroup" aria-label={t("app.plan.accountsLabel")} class="flex flex-col" data-testid="settings-account-list">
    {#each choices as c (c.id || "default")}
      {@const on = c.id === active || (!envToken && active === "" && c.id === "cli")}
      {@const own = accounts.some((a) => a.id === c.id)}
      {@const res = tests[c.id]}
      <div class={`${ROW} flex-wrap`}>
        <button
          type="button"
          role="radio"
          aria-checked={on}
          disabled={busy}
          onclick={() => !on && pick(c.id)}
          data-testid="settings-account-option"
          class="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
        >
          <span class="min-w-0 flex-1 truncate">{c.name}</span>
          {#if own}<span class="text-muted-foreground text-xs" data-testid="settings-account-token-set">{t("settings.account.tokenSet")}</span>{/if}
          {#if on}<CheckIcon class="size-3.5 shrink-0" aria-hidden="true" />{/if}
        </button>
        {#if own}
          <Button variant="outline" size="sm" class={btn} disabled={isBusy(c.id)} aria-busy={isBusy(c.id)} onclick={() => void test(c.id)} data-testid="settings-account-test">
            {#if isBusy(c.id)}<LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />{/if}
            {t("settings.account.test")}
          </Button>
          <Button variant="destructive" size="sm" class={btn} disabled={busy} onclick={() => void run({ type: "claude.account.remove", id: c.id })} data-testid="settings-account-remove">{t("settings.account.remove")}</Button>
        {/if}
        {#if res && !("busy" in res)}
          <span role={res.ok ? "status" : "alert"} title={res.text} class={`min-w-0 basis-full truncate px-1 text-xs ${res.ok ? "text-muted-foreground" : "text-destructive"}`} data-testid="settings-account-test-result" data-ok={res.ok}>{res.text}</span>
        {/if}
      </div>
    {/each}
  </div>
  <div class={ROW}>
    <div class="min-w-0 flex-1">
      <span class="block text-sm">{t("settings.account.login")}</span>
      <span id="settings-account-hint" class="block text-muted-foreground text-xs">{t("settings.account.loginHint")}</span>
    </div>
    <button type="button" onclick={onLogin} aria-describedby="settings-account-hint" class="h-8 rounded-md border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-claude-login">{t("settings.account.loginAction")}</button>
  </div>
  <div class="flex flex-col gap-2 border-t py-2">
    <span class="text-sm">{t("settings.account.add")}</span>
    <div class="flex items-center gap-2">
      <input bind:value={name} maxlength={60} placeholder={t("settings.account.name")} aria-label={t("settings.account.name")} class={INPUT} data-testid="settings-account-name" />
      <input
        type="password"
        autocomplete="off"
        bind:value={token}
        onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && add()}
        placeholder={t("settings.account.token")}
        aria-label={t("settings.account.token")}
        aria-describedby="settings-account-token-hint"
        class={INPUT}
        data-testid="settings-account-token"
      />
      <Button size="sm" class={btn} disabled={busy || !name.trim() || !token.trim()} onclick={add} data-testid="settings-account-add">{t("settings.account.addAction")}</Button>
    </div>
    <span id="settings-account-token-hint" class="text-muted-foreground text-xs">{t("settings.account.tokenHint")}</span>
    <span class="text-muted-foreground text-xs">{t("settings.account.cloudHint")}</span>
  </div>
</section>
