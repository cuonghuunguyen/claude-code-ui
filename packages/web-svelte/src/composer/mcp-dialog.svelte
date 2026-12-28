<script lang="ts" module>
  /** Status polling: every 2 s while an OAuth flow waits (the extension's), every 5 s while a server is connecting. */
  export const AUTH_POLL_MS = 2000;
  export const PENDING_POLL_MS = 5000;
</script>

<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // "MCP servers" dialog (/mcp), behaves like the Claude Code VS Code extension's: list by config scope, detail with the actions the
  // status allows, OAuth with paste-back, tools, add form, remove. Logic and texts in mcp.ts.
  import { tick, untrack } from "svelte";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { ConfigCapabilities, ConfigScope, Engine, McpAddConfig, McpAuthResult, McpAuthState, McpListResult, McpServerInfo } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { cn } from "@web/lib/utils";
  import {
    actionError,
    actionLabel,
    actionsFor,
    authGap,
    canRemove,
    errorLine,
    groupServers,
    removeGap,
    resultText,
    safeAuthUrl,
    scopeLabel,
    switched,
    type McpAction,
  } from "@web/mcp.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import RowNoteLine from "@/components/app/config-dialog-row-note.svelte";
  import { Button } from "@/components/ui/button";
  import { locale as localeRune, t } from "@/lib/runes/i18n.svelte";
  import { createSwitchSaves, mayHaveSaved, type SaveResult } from "@/lib/runes/switch-saves.svelte.ts";
  import AddServer from "./mcp-dialog-add-server.svelte";
  import Remove from "./mcp-dialog-remove.svelte";
  import StatusBadge from "./mcp-dialog-status-badge.svelte";

  const loc = localeRune(); // the @web/mcp.ts helpers read the language without a rune: the template re-runs them on a change
  const DOCS = "https://code.claude.com/docs/en/mcp";

  type Busy = { server: string; action: McpAction | "remove" };

  /**
   * `cwd`: the project (session cwd or the new-session tab's project); `sessionId`: the shown session, whose live query answers
   * when it has one. `server`: opens that server's detail. `changed`: bumped on `config.changed` for `cwd`.
   */
  type Props = {
    open: boolean;
    cwd: string;
    sessionId?: string;
    server?: string;
    changed?: number;
    /** The Engine of the shown session or tab; absent = Claude. */
    engine?: Engine;
    /** What the Engine's MCP dialog can do (`capabilities.config`); absent = Claude's full set. */
    config?: ConfigCapabilities;
    request: <T>(msg: Request) => Promise<T>;
    onClose: () => void;
    /** A switch failed to save after the dialog closed. */
    onNotice?: (text: string) => void;
  };
  let { open, cwd, sessionId, server: initialServer, changed = 0, engine, config, request, onClose, onNotice }: Props = $props();

  let servers = $state.raw<McpServerInfo[]>([]);
  let loading = $state(true);
  let retrying = $state(false);
  let loadError = $state<string>();
  let selected = $state<string | undefined>(untrack(() => initialServer));
  let busy = $state<Busy>();
  let error = $state<string>();
  let success = $state<string>();
  let showTools = $state(false);
  // OAuth flow waiting for the browser: the server and its sign-in page.
  let waiting = $state<string>();
  let authUrl = $state<string>();
  let opened = $state(false);
  /** Set: the sign-in page returns to claude-ui, which is asked how it ended; nothing to paste. */
  let flow = $state<string>();
  let callbackUrl = $state("");
  let adding = $state(false);
  let formBusy = $state(false);
  let filter = $state("");

  const endWait = () => ((waiting = undefined), (flow = undefined));
  const saves = createSwitchSaves<boolean, McpListResult | undefined>();
  /** A save of another project or Engine never marks a row here. */
  const keyOf = (name: string) => `${engine ?? ""}\0${cwd}\0${name}`;

  const base = $derived({ cwd, ...(sessionId && { sessionId }), ...(engine && { engine }) });
  // A slower older answer must not replace a newer one.
  let sent = 0;
  let shown = 0;
  async function checkFlow() {
    const id = flow;
    if (!id) return;
    // A failed request: the next poll asks again.
    const r = await request<McpAuthState>({ type: "mcp.authResult", id }).catch(() => undefined);
    if (!r || flow !== id || r.state === "waiting") return;
    endWait();
    if (r.state === "done") {
      success = resultText.authenticate();
      void load();
    } else if (r.state === "denied") error = t("session.mcpDialog.signInDenied");
    else if (r.state === "expired") error = t("session.mcpDialog.signInExpired");
    else error = r.error ? `${actionError("authenticate")}: ${r.error}` : actionError("authenticate");
  }
  async function load() {
    const n = ++sent;
    try {
      const r = await request<McpListResult>({ type: "mcp.list", ...base });
      if (n < shown) return;
      shown = n;
      loadError = undefined;
      servers = r.servers;
      for (const s of r.servers) saves.seen(keyOf(s.name), s.status !== "disabled");
      const w = r.servers.find((s) => s.name === waiting);
      if (w?.status === "connected") {
        if (flow) success = resultText.authenticate();
        endWait();
      }
    } catch (e) {
      if (n < shown) return;
      shown = n;
      loadError = (e as Error).message || t("session.mcp.loadFailed");
    } finally {
      if (n === shown) (loading = false), (retrying = false);
    }
  }

  // The app rebuilds the whole props object on any change (lazy-dialog.svelte): effects watch these, which change only with their value.
  const scope = $derived(open ? JSON.stringify([cwd, sessionId, engine]) : undefined);
  const rev = $derived(changed);
  $effect(() => {
    if (!scope) return;
    untrack(() => {
      servers = [];
      loading = true;
      selected = initialServer;
      busy = undefined;
      error = undefined;
      success = undefined;
      showTools = false;
      endWait();
      adding = false;
      filter = "";
      saves.clearNotes();
      void load();
    });
  });
  const asked = $derived(initialServer);
  $effect(() => {
    const s = asked;
    untrack(() => void (open && (selected = s)));
  });
  // The folder was reloaded (config.changed): the saved-for-later text no longer holds.
  $effect(() => {
    const c = rev;
    untrack(() => {
      if (!open || !c) return;
      if (success === t("session.mcpDialog.savedLater")) success = undefined;
      void load();
    });
  });
  const pending = $derived(servers.some((s) => s.status === "pending"));
  const poll = $derived(open && (waiting ? AUTH_POLL_MS : pending && PENDING_POLL_MS));
  $effect(() => {
    if (!poll) return;
    const timer = setInterval(() => (void load(), void checkFlow()), poll);
    return () => clearInterval(timer);
  });
  // The shown server left the list (removed elsewhere, disabled by a plugin change): back to the list.
  $effect(() => {
    if (!loading && selected && servers.length && !servers.some((s) => s.name === selected)) ((selected = undefined), endWait());
  });

  const clear = () => ((error = undefined), (success = undefined));
  /** Opens a server's detail, or the list (which ends a waiting OAuth block, as the extension's Back does). */
  const show = (name?: string) => {
    clear();
    selected = name;
    showTools = false;
    if (!name) endWait();
  };
  /** Runs an action with its busy label, then the success text or the error, then refreshes the list. */
  const act = async (server: string, action: Busy["action"], run: () => Promise<unknown>, ok: string, after?: () => void) => {
    clear();
    saves.note(keyOf(server));
    busy = { server, action };
    try {
      const r = (await run()) as McpListResult | undefined;
      // Saved, but the Engine loads it when the folder is idle.
      success = r?.applied === false ? t("session.mcpDialog.savedLater") : ok;
      after?.();
    } catch (e) {
      // The failure text of the action, with the CLI's reason when it gives one.
      const reason = (e as Error).message;
      error = reason ? `${actionError(action)}: ${reason}` : actionError(action);
    } finally {
      busy = undefined;
      await load();
    }
  };
  /** Back to the whole list after Disable or Remove (a filter would show only part of it). */
  const toList = () => ((selected = undefined), endWait(), (filter = ""));
  const named = (type: "mcp.reconnect" | "mcp.clearAuth", name: string) => request({ type, ...base, name });
  /** The row changes at the click; the save runs behind it. */
  function setSwitch(name: string, enabled: boolean) {
    clear();
    const msg = { type: "mcp.toggle", ...base, name, enabled } as const;
    const key = keyOf(name);
    void saves.set(key, { value: enabled, save: () => request<McpListResult | undefined>(msg), done: (on, r) => saved(name, key, on, r) });
    if (!enabled) toList();
  }
  function saved(name: string, key: string, on: boolean, r: SaveResult<McpListResult | undefined>) {
    const action = on ? "enable" : "disable";
    const text = r.ok ? "" : t("session.configDialog.switchFailed", { name, error: r.error.message || actionError(action) });
    if (!open || key !== keyOf(name)) return void (r.ok || onNotice?.(text));
    // A list asked before the save ended is older than the save.
    shown = sent + 1;
    if (r.ok) {
      const row = r.reply?.servers?.find((s) => s.name === name);
      servers = servers.map((s) => (s.name === name ? switched(row ?? s, on) : s));
      // Saved, but the Engine loads it when the folder is idle.
      success = r.reply?.applied === false ? t("session.mcpDialog.savedLater") : resultText[action](name);
      return void load();
    }
    // `load()` drops the note if the save had arrived all the same (the connection dropped before the reply).
    saves.note(key, { kind: "error", text, wanted: mayHaveSaved(r.error) ? on : undefined });
    void load();
  }
  const run: Record<McpAction, (name: string) => unknown> = {
    reconnect: (n) => act(n, "reconnect", () => named("mcp.reconnect", n), resultText.reconnect(n)),
    clearAuth: (n) => act(n, "clearAuth", () => named("mcp.clearAuth", n), resultText.clearAuth(n)),
    disable: (n) => setSwitch(n, false),
    enable: (n) => setSwitch(n, true),
    authenticate: (n) => authenticate(n),
  };
  /** With a sign-in that returns to claude-ui only reads: a reconnect would replace the Engine's waiting sign-in. */
  const checkConnection = (n: string) => (flow ? (void load(), void checkFlow()) : ((waiting = undefined), run.reconnect(n)));

  /** `manual`: the sign-in page does not return to claude-ui, the user pastes its address. */
  async function authenticate(name: string, manual = false) {
    clear();
    busy = { server: name, action: "authenticate" };
    // Opened now, in the click: a tab opened after the reply would be blocked as a popup.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const r = await request<McpAuthResult>({ type: "mcp.authenticate", ...base, name, ...(manual && { manual }) });
      if (r.authUrl && !safeAuthUrl(r.authUrl)) throw new Error(t("session.mcpDialog.signInNotOpened", { url: r.authUrl }));
      if (r.authUrl && tab && !r.opened) tab.location.href = r.authUrl;
      else tab?.close();
      if (r.requiresUserAction) {
        waiting = name;
        authUrl = r.authUrl;
        opened = !!r.opened;
        flow = r.callback;
        callbackUrl = "";
        if (manual) await tick().then(() => document.querySelector<HTMLInputElement>('[data-testid="mcp-callback"]')?.focus());
      } else {
        success = resultText.authenticate();
        await load();
      }
    } catch (e) {
      tab?.close();
      error = (e as Error).message || actionError("authenticate");
    } finally {
      busy = undefined;
    }
  }
  async function submitCallback(name: string) {
    const url = callbackUrl.trim();
    if (!url) return;
    try {
      await request({ type: "mcp.oauthCallback", ...base, name, callbackUrl: url });
      callbackUrl = "";
      endWait();
      void checkConnection(name);
    } catch (e) {
      error = (e as Error).message || actionError("callback");
    }
  }
  const remove = (name: string, scope: ConfigScope) =>
    act(name, "remove", () => request({ type: "mcp.remove", cwd, ...(engine && { engine }), name, scope }), resultText.remove(name, scope), toList);
  const add = async (name: string, scope: ConfigScope, config: McpAddConfig) => {
    const r = await request<McpListResult | undefined>({ type: "mcp.add", cwd, ...(engine && { engine }), name, scope, config });
    success = r?.applied === false ? t("session.mcpDialog.savedLater") : resultText.add(name, scope);
    adding = false;
    filter = "";
    void load();
  };

  /** An Engine with own texts takes a pasted address only when it says so. */
  const canPaste = $derived(!opened && !flow && (!config?.texts || !!config.texts.signInCallback));
  const view = $derived(
    servers.map((s) => {
      const on = saves.wanted.get(keyOf(s.name));
      return on === undefined ? s : switched(s, on);
    }),
  );
  const current = $derived(view.find((s) => s.name === selected));
  const groups = $derived(groupServers(view, filter));
  const empty = $derived(!servers.length && !loadError);
</script>

{#snippet banners()}
  {#if success}<Banner kind="success">{success}</Banner>{/if}
  {#if error}<Banner kind="error">{error}</Banner>{/if}
{/snippet}

{#snippet addButton()}
  <Button variant="secondary" class="self-start max-md:h-11" onclick={() => (clear(), (adding = true))} data-testid="mcp-add">
    {t("session.mcpDialog.addServer")}
  </Button>
{/snippet}

{#snippet footer()}
  <a href={DOCS} target="_blank" rel="noopener noreferrer" class="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center">
    {t("session.mcpDialog.learnMore")}
  </a>
{/snippet}

<ConfigDialog title={t("session.mcpDialog.title")} {open} {onClose} busy={formBusy || busy?.action === "remove"} testId="mcp-dialog" footer={config?.texts ? undefined : footer}>
  {#if loading}<p class="text-muted-foreground text-sm">{t("session.mcpDialog.loading")}</p>{/if}
  {#if retrying && !adding}<p class="text-muted-foreground text-sm">{t("session.mcpDialog.retrying")}</p>{/if}
  {#if !loading && !retrying && !adding && empty}
    <div class="flex flex-col items-start gap-3 py-2">
      {@render banners()}
      <p class="text-muted-foreground text-sm">{t("session.mcpDialog.empty")}</p>
      {@render addButton()}
    </div>
  {/if}
  {#if loadError && !adding}
    <Banner kind="error">
      {t("session.mcpDialog.loadFailed", { error: loadError })}
      <br />
      <button
        type="button"
        class="underline underline-offset-4"
        onclick={() => {
          retrying = true;
          void load();
        }}
      >
        {t("session.mcpDialog.retry")}
      </button>
    </Banner>
  {/if}
  {#if loadError && !adding && !current && !servers.length}{@render addButton()}{/if}
  {#if !loading && !adding && servers.length > 0 && !current}
    {@render banners()}
    <label class="relative flex items-center">
      <SearchIcon class="pointer-events-none absolute left-3 size-4 text-faint" aria-hidden="true" />
      <input
        {@attach focusOnMount}
        type="text"
        bind:value={filter}
        placeholder={t("session.mcpDialog.filter")}
        aria-label={t("session.mcpDialog.filter")}
        autocomplete="off"
        spellcheck={false}
        class="h-9 w-full rounded-md bg-secondary/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary max-md:h-11 max-md:text-base"
        data-testid="mcp-filter"
      />
    </label>
    {#if !groups.length}<p class="py-6 text-center text-muted-foreground text-sm">{t("session.mcpDialog.noMatch")}</p>{/if}
    <div class="flex flex-col gap-4" data-testid="mcp-list">
      {#each groups as [scope, list] (scope)}
        <div class="flex flex-col gap-px">
          <p class="my-1.5 px-3 text-[13px] text-muted-foreground leading-4" data-testid="mcp-scope">
            {(loc.locale, scopeLabel(scope))} ({list.length})
          </p>
          {#each list as s (s.name)}
            {@const saving = saves.wanted.has(keyOf(s.name))}
            {@const note = saves.notes.get(keyOf(s.name))}
            <div
              role="button"
              tabindex={0}
              onclick={() => show(s.name)}
              onkeydown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                if (!e.repeat) show(s.name);
              }}
              class={cn(
                "flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-[13px] outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring max-md:h-11",
                s.status === "disabled" && "opacity-60",
              )}
              data-testid="mcp-row"
              data-saving={saving || undefined}
            >
              <span class="min-w-0 truncate font-medium">{s.name}</span>
              <span class={cn("contents", saving && "*:motion-safe:animate-pulse")}><StatusBadge status={s.status} /></span>
            </div>
            {#if note}<RowNoteLine {note} />{/if}
          {/each}
        </div>
      {/each}
    </div>
    {@render addButton()}
  {/if}
  {#if !loading && adding}
    <AddServer {config} onSubmit={add} onBack={() => (adding = false)} onBusy={(b) => (formBusy = b)} />
  {/if}
  {#if !loading && !adding && current}
    {@const cur = current}
    <div class="flex flex-col items-start gap-3" data-testid="mcp-detail">
      <Button
        variant="ghost"
        size="sm"
        {@attach focusOnMount}
        class="-ml-2 text-muted-foreground max-md:h-11"
        onclick={() => show(undefined)}
        onkeydown={(e) => e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault()}
      >
        {t("session.mcpDialog.back")}
      </Button>
      {@render banners()}
      {#if saves.notes.get(keyOf(cur.name))}<Banner kind="error">{saves.notes.get(keyOf(cur.name))!.text}</Banner>{/if}
      {#if !error && cur.error}<Banner kind="error">{(loc.locale, errorLine(cur.error))}</Banner>{/if}
      <div class="flex min-w-0 max-w-full items-center gap-2" data-saving={saves.wanted.has(keyOf(cur.name)) || undefined}>
        <h3 class="min-w-0 truncate font-medium text-[15px]">{cur.name}</h3>
        <span class={cn("contents", saves.wanted.has(keyOf(cur.name)) && "*:motion-safe:animate-pulse")}><StatusBadge status={cur.status} /></span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <!-- Enable and Disable are one button, so it keeps the focus when it switches. -->
        {#each actionsFor(cur, waiting === cur.name, config) as a (a === "enable" || a === "disable" ? "switch" : a)}
          {@const saving = saves.wanted.has(keyOf(cur.name))}
          <Button
            variant={a === "clearAuth" ? "destructive" : a === "authenticate" || a === "enable" ? "default" : "secondary"}
            class="max-md:h-11"
            disabled={a === "enable" || a === "disable" ? busy?.server === cur.name : saving || (a === "reconnect" ? busy?.server === cur.name : !!busy)}
            onclick={() => run[a](cur.name)}
            data-testid={`mcp-${a}`}
          >
            {(loc.locale, actionLabel(a, busy?.server === cur.name && busy.action === a))}
          </Button>
        {/each}
        {#if canRemove(cur, config)}
          {#key cur.name}
            <Remove name={cur.name} scope={cur.scope} disabled={!!busy || saves.wanted.has(keyOf(cur.name))} removing={busy?.server === cur.name && busy.action === "remove"} onRemove={() => remove(cur.name, cur.scope)} />
          {/key}
        {/if}
      </div>
      {#if removeGap(cur, config)}<p class="text-muted-foreground text-sm" data-testid="mcp-remove-gap">{(loc.locale, removeGap(cur, config))}</p>{/if}
      {#if waiting === cur.name && cur.status !== "connected"}
        <div class="flex w-full flex-col gap-2 rounded-md bg-secondary/60 p-3 text-sm" data-testid="mcp-auth-wait">
          <div class="flex flex-wrap items-center gap-2">
            <span role="status">{t(flow ? "session.mcpDialog.waitingSignInAuto" : "session.mcpDialog.waitingSignIn")}</span>
            <Button variant="secondary" size="sm" class="max-md:h-11" onclick={() => checkConnection(cur.name)}>
              {t("session.mcpDialog.checkConnection")}
            </Button>
          </div>
          {#if opened}<span data-testid="mcp-sign-in-opened">{t("session.mcpDialog.signInOpened")}</span>{/if}
          {#if flow}
            <Button variant="secondary" size="sm" class="self-start max-md:h-11" onclick={() => void authenticate(cur.name, true)} data-testid="mcp-paste-instead">
              {t("session.mcpDialog.pasteInstead")}
            </Button>
          {/if}
          <!-- The CLI's redirect listener is on the daemon machine: a phone's redirect fails, so its URL is pasted here. -->
          {#if canPaste}
            <strong class="font-medium">{config?.texts?.signInCallback ?? t(config ? "session.mcpDialog.callbackHintOpenCode" : "session.mcpDialog.callbackHint")}</strong>
            <div class="flex gap-2">
              <input
                type="text"
                bind:value={callbackUrl}
                onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && void submitCallback(cur.name)}
                placeholder={t("session.mcpDialog.callbackPlaceholder")}
                aria-label={t("session.mcpDialog.callbackLabel")}
                autocomplete="off"
                spellcheck={false}
                class="h-8 min-w-0 flex-1 rounded-md bg-background px-3 text-sm outline-none ring-1 ring-border placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:text-base"
                data-testid="mcp-callback"
              />
              <Button class="max-md:h-11" onclick={() => void submitCallback(cur.name)}>
                {t("session.mcpDialog.submit")}
              </Button>
            </div>
          {/if}
          {#if authUrl && !opened}
            <a href={authUrl} target="_blank" rel="noopener noreferrer" class="self-start text-muted-foreground underline underline-offset-4 hover:text-foreground max-md:inline-flex max-md:min-h-11 max-md:items-center">
              {t("session.mcpDialog.reopenAuth")}
            </a>
          {/if}
        </div>
      {/if}
      {#if authGap(cur, config)}<p class="text-muted-foreground text-sm" data-testid="mcp-auth-gap">{(loc.locale, authGap(cur, config))}</p>{/if}
      {#if cur.status === "connected" && config?.gaps.mcpTools && !cur.tools?.length}<p class="text-muted-foreground text-sm" data-testid="mcp-tools-gap">{config.gaps.mcpTools}</p>{/if}
      {#if cur.status === "connected" && !!cur.tools?.length}
        <button type="button" class="text-muted-foreground text-sm hover:text-foreground max-md:min-h-11" onclick={() => (showTools = !showTools)} aria-expanded={showTools} data-testid="mcp-tools-toggle">
          {showTools ? t("session.mcpDialog.hideTools") : t("session.mcpDialog.viewTools", { count: cur.tools.length })}
        </button>
      {/if}
      {#if showTools && cur.tools}
        <ul class="flex w-full flex-col gap-px" data-testid="mcp-tools">
          {#each cur.tools as tool (tool.name)}
            <li class="flex min-h-8 items-center gap-2 rounded-md px-3 text-[13px]">
              <span class="min-w-0 truncate font-mono">{tool.name}</span>
              {#if tool.readOnly}<span class="rounded px-1.5 py-0.5 text-muted-foreground text-xs ring-1 ring-border">{t("session.mcpDialog.readOnly")}</span>{/if}
              {#if tool.destructive}<span class="rounded px-1.5 py-0.5 text-destructive text-xs ring-1 ring-destructive/40">{t("session.mcpDialog.destructive")}</span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</ConfigDialog>
