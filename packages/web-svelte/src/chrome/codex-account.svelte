<script lang="ts">
  // The login of Codex: its state, sign-in (page in this browser, code, API key) and sign-out. Codex keeps the credentials.
  import type { CodexAccount, CodexAccountResult, CodexLogin } from "@claude-ui/protocol";
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { onDestroy, tick, untrack } from "svelte";
  import type { Request } from "@web/client.ts";
  import { safeAuthUrl } from "@web/mcp.ts";
  import { onDaemonMachine } from "@web/open-external-menu.ts";
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { INPUT } from "./opencode-providers.ts";

  type Props = {
    request: <T>(m: Request) => Promise<T>;
    /** The daemon's last push: also a change made by another page. */
    pushed?: CodexAccountResult;
    /** Codex started or ended. */
    onChanged?: () => void;
  };
  let { request, pushed, onChanged }: Props = $props();

  type Method = "browser" | "device" | "apiKey";
  /** The browser sign-in calls back to the machine of Codex. */
  const local = onDaemonMachine();
  const METHODS: Method[] = local ? ["browser", "device", "apiKey"] : ["device", "apiKey"];
  /** A push can be missed while the page sleeps: a phone that shows the sign-in page. */
  const POLL_MS = 5000;

  let root = $state<HTMLDivElement>();
  let account = $state.raw<CodexAccount>();
  let loading = $state(false);
  /** Of reading the account or of the sign-out. */
  let error = $state<string>();
  let method = $state<Method>(METHODS[0]!);
  let key = $state("");
  let keyMissing = $state(false);
  let busy = $state(false);
  let waiting = $state.raw<CodexLogin>();
  let failure = $state<string>();
  let copied = $state(false);
  let asking = $state(false);
  let attempt = 0;
  /** The sign-in the user cancelled: its end is no failure. */
  let cancelled: string | undefined;

  /** Runs `change`; the focus goes to the first of `ids` that is there then, when it was in this block. */
  async function moving(ids: string[], change: () => void) {
    const at = document.activeElement;
    const mine = !at || at === document.body || !!root?.contains(at);
    change();
    if (!mine) return;
    await tick();
    ids.map((id) => root?.querySelector<HTMLElement>(`[data-testid="${id}"]`)).find((el) => el)?.focus();
  }

  function take(next: CodexAccount | undefined) {
    if (!next) return;
    const was = account?.state;
    account = next;
    error = undefined;
    if (was && (was === "stopped") !== (next.state === "stopped")) onChanged?.();
  }
  const ended = (why?: string) => ((waiting = undefined), (failure = why && t("settings.codex.account.failed", { error: why })));

  /** `asked`: an answer, so a sign-in it does not name is over. */
  function apply(r: CodexAccountResult, asked = false) {
    if (waiting && waiting.loginId === cancelled) return take(r.account);
    const mine = waiting && r.login?.id === waiting.loginId;
    if (waiting && (mine ? r.login!.ok !== undefined : asked))
      return void moving(["settings-codex-logout", "settings-codex-login", "settings-codex-account-show"], () => {
        take(r.account);
        ended(mine && r.login!.ok ? undefined : (r.login?.error ?? t("settings.codex.account.interrupted")));
      });
    take(r.account);
  }

  const load = (start?: true) => {
    loading = true;
    return request<CodexAccountResult>({ type: "codex.account", ...(start && { start }) })
      .then(
        (r) => (start ? void moving(["settings-codex-logout", "settings-codex-login"], () => apply(r)) : apply(r)),
        (e: Error) => (error = e.message),
      )
      .finally(() => (loading = false));
  };
  void load();
  $effect(() => {
    const r = pushed;
    if (r) untrack(() => apply(r));
  });
  $effect(() => {
    if (!waiting) return;
    const { loginId } = waiting;
    const timer = setInterval(() => {
      request<CodexAccountResult>({ type: "codex.account" }).then(
        (r) => waiting?.loginId === loginId && apply(r, true),
        () => {},
      );
    }, POLL_MS);
    return () => clearInterval(timer);
  });
  onDestroy(() => (attempt++, (key = "")));

  function submit() {
    if (busy) return;
    failure = undefined;
    const value = key.trim();
    keyMissing = method === "apiKey" && !value;
    if (keyMissing) return void root?.querySelector<HTMLElement>('[data-testid="settings-codex-key"]')?.focus();
    // Not kept, whatever the answer is.
    key = "";
    const mine = ++attempt;
    // Opened inside the click: a tab opened after the await is blocked as a popup.
    const tab = method === "browser" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    const failed = (why: string) => moving([method === "apiKey" ? "settings-codex-key" : "settings-codex-login"], () => ((busy = false), ended(why)));
    busy = true;
    request<CodexLogin | CodexAccountResult>(method === "apiKey" ? { type: "codex.login", method, key: value } : { type: "codex.login", method }).then(
      (r) => {
        if (mine !== attempt) return tab?.close();
        if (!("loginId" in r)) return void moving(["settings-codex-logout"], () => ((busy = false), take(r.account)));
        if (!safeAuthUrl(r.url)) {
          tab?.close();
          void request({ type: "codex.loginCancel", loginId: r.loginId }).catch(() => {});
          return void failed(t("settings.codex.account.unsafe"));
        }
        if (tab) tab.location.href = r.url;
        void moving(["settings-codex-login-link"], () => ((busy = false), (waiting = r)));
      },
      (e: Error) => {
        tab?.close();
        if (mine === attempt) void failed(e.message);
      },
    );
  }
  function cancel() {
    const id = (cancelled = waiting!.loginId);
    void request({ type: "codex.loginCancel", loginId: id }).catch(() => {});
    // Sign in takes Cancel's place: swapped at once, a double click starts a new sign-in.
    setTimeout(() => void moving(["settings-codex-login"], () => waiting?.loginId === id && ended()), 150);
  }
  function signOut() {
    asking = false;
    request<CodexAccountResult>({ type: "codex.logout" }).then(
      (r) => moving(["settings-codex-login"], () => take(r.account)),
      (e: Error) => (error = e.message),
    );
  }
  const copy = () => void navigator.clipboard.writeText(waiting!.code!).then(() => ((copied = true), setTimeout(() => (copied = false), 2000)), () => {});

  const text = $derived.by(() => {
    if (!account) return "";
    if (account.state !== "chatgpt") return t(`settings.codex.account.${account.state}`);
    const line = account.email ? t("settings.codex.account.as", { email: account.email }) : t("settings.codex.account.chatgpt");
    return account.plan ? t("settings.codex.account.plan", { text: line, plan: account.plan[0]!.toUpperCase() + account.plan.slice(1) }) : line;
  });
  const signedIn = $derived(account?.state === "chatgpt" || account?.state === "apiKey");
</script>

{#snippet spinner()}
  <LoaderCircleIcon class="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
{/snippet}

<div bind:this={root} class="flex flex-col gap-2 border-t py-2" data-testid="settings-codex-account">
  <h4 class="font-medium text-[13px] text-muted-foreground">{t("settings.codex.account.title")}</h4>
  <div class="flex flex-wrap items-center gap-2">
    <p class="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]" role="status">
      {#if loading && !account}
        <span class="flex items-center gap-2 text-muted-foreground">{@render spinner()}{t("settings.codex.account.loading")}</span>
      {:else}
        <span data-testid="settings-codex-account-state">{text}</span>
      {/if}
    </p>
    {#if signedIn}
      <Button variant="outline" size="sm" onclick={() => (asking = true)} class="max-md:h-11" data-testid="settings-codex-logout">{t("settings.codex.account.signOut")}</Button>
    {:else if account?.state === "stopped" || (!account && error)}
      <Button variant="secondary" size="sm" disabled={loading} aria-busy={loading} onclick={() => void load(true)} class="max-md:h-11" data-testid="settings-codex-account-show">
        {#if loading}{@render spinner()}{/if}
        {t(error ? "settings.codex.account.retry" : "settings.codex.account.show")}
      </Button>
    {/if}
  </div>
  {#if error}<p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]" data-testid="settings-codex-account-error">{error}</p>{/if}

  {#if waiting}
    <div class="flex flex-col gap-2">
      <a href={waiting.url} target="_blank" rel="noopener noreferrer" class="self-start rounded-sm text-sm underline outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:inline-flex max-md:min-h-11 max-md:items-center" data-testid="settings-codex-login-link">{t("settings.codex.account.open")}</a>
      {#if waiting.code}
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm">{t("settings.codex.account.code")}</span>
          <code class="select-all rounded-md border bg-muted px-2 py-1 font-mono text-base tracking-wider" data-testid="settings-codex-code">{waiting.code}</code>
          <!-- Without a secure origin (http by a LAN name) the browser has no clipboard: the code is selected with one tap. -->
          {#if navigator.clipboard}
            <Button type="button" variant="outline" size="sm" onclick={copy} class="max-md:h-11" data-testid="settings-codex-code-copy">
              {#if copied}<CheckIcon aria-hidden="true" />{:else}<CopyIcon aria-hidden="true" />{/if}
              {t(copied ? "settings.codex.account.copied" : "settings.codex.account.copy")}
            </Button>
          {/if}
        </div>
      {/if}
      <div class="flex flex-wrap items-center gap-2">
        <p role="status" class="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground text-sm" data-testid="settings-codex-login-wait">{@render spinner()}{t("settings.codex.account.waiting")}</p>
        <Button type="button" variant="outline" size="sm" onclick={cancel} class="max-md:h-11" data-testid="settings-codex-login-cancel">{t("sidebar.cancel")}</Button>
      </div>
    </div>
  {:else if account?.state === "signedOut"}
    <form class="flex flex-col gap-2" novalidate onsubmit={(e) => (e.preventDefault(), submit())} data-testid="settings-codex-login-form">
      <fieldset class="flex flex-col gap-1" disabled={busy}>
        <legend class="sr-only">{t("settings.codex.account.method")}</legend>
        {#each METHODS as m (m)}
          <label class="flex min-h-8 cursor-pointer items-center gap-2 text-sm max-md:min-h-11">
            <input type="radio" name="codex-method" value={m} checked={m === method} onchange={() => ((method = m), (key = ""), (keyMissing = false), (failure = undefined))} data-testid="settings-codex-method" />
            {t(`settings.codex.account.${m === "apiKey" ? "key" : m}`)}
          </label>
        {/each}
      </fieldset>
      {#if method === "device"}
        <p class="text-muted-foreground text-xs">{t("settings.codex.account.deviceHint")}</p>
      {:else if method === "apiKey"}
        <label class="flex flex-col gap-1">
          <span class="text-sm">{t("settings.codex.account.keyLabel")}</span>
          <input type="password" bind:value={key} oninput={() => (keyMissing = false)} autocomplete="off" spellcheck={false} readonly={busy} aria-invalid={keyMissing} aria-describedby="settings-codex-key-hint settings-codex-key-error" class={INPUT} data-testid="settings-codex-key" />
          <span id="settings-codex-key-hint" class="text-muted-foreground text-xs">{t("settings.codex.account.keyHint")}</span>
          {#if keyMissing}<span id="settings-codex-key-error" role="alert" class="text-destructive text-xs" data-testid="settings-codex-key-error">{t("settings.codex.account.keyEmpty")}</span>{/if}
        </label>
      {/if}
      {#if failure}<p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]" data-testid="settings-codex-login-error">{failure}</p>{/if}
      <Button type="submit" size="sm" disabled={busy} aria-busy={busy} class="self-start max-md:h-11" data-testid="settings-codex-login">
        {#if busy}{@render spinner()}{/if}
        {t(failure ? "settings.codex.account.retry" : "settings.codex.account.signIn")}
      </Button>
    </form>
  {:else if failure}
    <p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]" data-testid="settings-codex-login-error">{failure}</p>
  {/if}
  <ConfirmDialog
    open={asking}
    title={t("settings.codex.account.signOutTitle")}
    description={t("settings.codex.account.signOutBody")}
    confirm={t("settings.codex.account.signOut")}
    destructive
    onConfirm={signOut}
    onCancel={() => (asking = false)}
    testId="settings-codex-logout"
  />
</div>
