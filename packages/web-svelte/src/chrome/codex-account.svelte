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
    /** Codex runs on another machine than the daemon of this page. */
    remote?: boolean;
    /** What the status line above says. */
    running: boolean;
    /** The daemon's last push: also a change made by another page. */
    pushed?: CodexAccountResult;
    /** The status line may be old. */
    onChanged?: () => void;
  };
  let { request, remote = false, running, pushed, onChanged }: Props = $props();

  type Method = "browser" | "device" | "apiKey";
  /** The browser sign-in calls back to the machine of Codex. */
  const local = untrack(() => !remote) && onDaemonMachine();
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

  /** Sign-in and account can come in two messages: how long the page waits for the second one. */
  const LOADING_MS = 10_000;
  /** Codex took the sign-in at this time, but still names no account. */
  let accepted: number | undefined;

  const signedIn = $derived(account?.state === "chatgpt" || account?.state === "apiKey");
  /** What the block shows; each has its own controls. */
  const view = $derived(waiting ? "waiting" : signedIn ? "in" : account?.state);
  /** The keyboard focus is in this block, or was when its element went away: then no `focusin` comes. */
  let mine = false;
  function onfocusin({ target }: FocusEvent) {
    if (!(target instanceof Element) || !root) return;
    if (root.contains(target) || target.closest('[data-testid="settings-codex-logout-dialog"]')) mine = true;
    // A dialog that holds the block takes the focus when nothing else has it.
    else if (!target.contains(root)) mine = false;
  }
  const MAIN = ["login-link", "logout", "login", "account-show", "account-state"];
  const find = (ids: string[]) => ids.map((id) => root?.querySelector<HTMLElement>(`[data-testid="settings-codex-${id}"]`)).find((el) => el);
  // The one rule for the focus, whichever of push and answer changes the view. In an effect: right after the change of the DOM, before the
  // focus trap of the dialog sees that the focused button is gone.
  $effect(() => {
    void view;
    if (mine) find(MAIN)?.focus();
  });
  /** After an answer that left the view: a disabled button lost the focus. */
  async function refocus(...ids: string[]) {
    await tick();
    if (mine && !root?.contains(document.activeElement)) find(ids)?.focus();
  }

  function take(next: CodexAccount | undefined) {
    if (!next) return;
    account = next;
    error = undefined;
    // Signed in on another page after a failure here.
    if (next.state !== "signedOut" && next.state !== "stopped") failure = undefined;
  }
  const ended = (why?: string) => ((waiting = undefined), (failure = why && !signedIn ? t("settings.codex.account.failed", { error: why }) : undefined));

  /** `asked`: an answer, so a sign-in it does not name is over. */
  function apply(r: CodexAccountResult, asked = false) {
    take(r.account);
    if (!waiting || waiting.loginId === cancelled) return;
    const own = r.login?.id === waiting.loginId ? r.login : undefined;
    if (own?.ok) accepted ??= Date.now();
    const interrupted = t("settings.codex.account.interrupted");
    if (accepted !== undefined) {
      if (account?.state !== "signedOut") ended();
      else if (Date.now() - accepted >= LOADING_MS) ended(interrupted);
    } else if (own ? own.ok === false : asked) ended(r.login?.error ?? interrupted);
  }

  const load = (start?: true) => {
    loading = true;
    return request<CodexAccountResult>({ type: "codex.account", ...(start && { start }) })
      .then((r) => apply(r), (e: Error) => (error = e.message))
      .finally(() => ((loading = false), void refocus("account-show")));
  };
  void load();
  // This block and the status line are asked for at different moments, and Codex can start or end in between: then both are asked again.
  const stopped = $derived(account && account.state === "stopped");
  $effect(() => {
    if (stopped !== undefined && stopped === running) untrack(() => (void load(), onChanged?.()));
  });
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
    const failed = (why: string) => ((busy = false), ended(why), refocus(method === "apiKey" ? "key" : "login"));
    busy = true;
    request<CodexLogin | CodexAccountResult>(method === "apiKey" ? { type: "codex.login", method, key: value } : { type: "codex.login", method }).then(
      (r) => {
        if (mine !== attempt) return tab?.close();
        if (!("loginId" in r)) return void ((busy = false), take(r.account));
        if (!safeAuthUrl(r.url)) {
          tab?.close();
          void request({ type: "codex.loginCancel", loginId: r.loginId }).catch(() => {});
          return void failed(t("settings.codex.account.unsafe"));
        }
        if (tab) tab.location.href = r.url;
        busy = false;
        accepted = undefined;
        waiting = r;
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
    setTimeout(() => waiting?.loginId === id && ended(), 150);
  }
  function signOut() {
    asking = false;
    request<CodexAccountResult>({ type: "codex.logout" }).then(
      (r) => take(r.account),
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
</script>

<svelte:document {onfocusin} />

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
        <span tabindex="-1" class="outline-none" data-testid="settings-codex-account-state">{text}</span>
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
    finalFocus={() => find(MAIN) ?? null}
    testId="settings-codex-logout"
  />
</div>
