<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  // "Manage Plugins" dialog (/plugins), behaves like the Claude Code VS Code extension's: tab Plugins (installed with switch,
  // Update, Uninstall, MCP chips; available with search and Install behind the scope picker), tab Marketplaces. Logic in plugins.ts.
  import { untrack } from "svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SearchIcon from "@lucide/svelte/icons/search";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import type {
    AvailablePlugin,
    ConfigCapabilities,
    Engine,
    InstalledPlugin,
    MarketplaceInfo,
    MarketplaceWriteResult,
    McpListResult,
    McpServerInfo,
    PluginsListResult,
    PluginUpdateFailure,
    PluginUpdateResult,
    PluginWriteResult,
    ReloadResult,
  } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { cn } from "@web/lib/utils";
  import { chipOf, failureDialog, filterAvailable, formatInstalls, INSTALL_SCOPES, marketplaceLink, marketplaceOf, marketplaceText, trustWarning, updateNotice, type FailureAction } from "@web/plugins.ts";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import RowNoteLine from "@/components/app/config-dialog-row-note.svelte";
  import Switch from "@/components/app/switch.svelte";
  import { Button } from "@/components/ui/button";
  import { locale as localeRune, t } from "@/lib/runes/i18n.svelte";
  import { createSwitchSaves, mayHaveSaved, type SaveResult } from "@/lib/runes/switch-saves.svelte.ts";
  import IconButton from "./plugins-dialog-icon-button.svelte";
  import Official from "./plugins-dialog-official.svelte";
  import Section from "./plugins-dialog-section.svelte";
  import SmallDialog from "./plugins-dialog-small-dialog.svelte";

  type Failure = { plugin: InstalledPlugin; kind: PluginUpdateFailure; message: string };

  /**
   * `cwd`: the project of the shown tab; `sessionId`: the shown session (its MCP status feeds the chips; Restart restarts it).
   * `changed`: bumped on `config.changed` for `cwd`. `reloadFailed`: the shown session's last plugin reload failed (restart banner).
   * `onRestarted`: sessions whose query was restarted (no longer failed).
   */
  type Props = {
    open: boolean;
    cwd: string;
    /** The Engine of the shown session or new-session tab; sent with every request. */
    engine?: Engine;
    /** What the Engine's Plugins dialog can do (`capabilities.config`); absent = Claude's full set. */
    config?: ConfigCapabilities;
    sessionId?: string;
    changed?: number;
    reloadFailed?: boolean;
    request: <T>(msg: Request) => Promise<T>;
    onRestarted: (sessionIds: string[]) => void;
    onClose: () => void;
    /** A switch failed to save after the dialog closed. */
    onNotice?: (text: string) => void;
  };
  let { open, cwd, engine, config, sessionId, changed = 0, reloadFailed, request, onRestarted, onClose, onNotice }: Props = $props();

  const CHIP: Record<string, string> = { connected: "bg-success", failed: "bg-destructive", "needs-auth": "bg-warning", pending: "bg-info" };

  let tab = $state<"plugins" | "marketplaces">("plugins");
  let loading = $state(true);
  let loadError = $state<string>();
  let installed = $state.raw<InstalledPlugin[]>([]);
  let available = $state.raw<AvailablePlugin[]>([]);
  /** The user asked for what can be installed (`pluginListUpdates`). */
  let browsing = $state(false);
  let errors = $state.raw<NonNullable<PluginsListResult["errors"]>>([]);
  let off = $state<string>();
  let marketplaces = $state.raw<MarketplaceInfo[]>([]);
  let servers = $state.raw<McpServerInfo[]>([]);
  let refreshing = $state(false);
  let search = $state("");
  let picking = $state<string>();
  let updating = $state<string>();
  let installing = $state<string>();
  let notice = $state<string>();
  let error = $state<string>();
  let failure = $state.raw<Failure>();
  // Sessions whose reload after this dialog's own change failed: the "Reload plugins" dialog.
  let failedReload = $state.raw<string[]>();
  let source = $state("");
  let adding = $state(false);
  let removing = $state<string>();
  let updatingMarketplace = $state<string>();
  let confirmRemove = $state<string>();
  /** A global plugin of an Engine with its own dialog (OpenCode): its removal cannot be undone here (install writes the project), so it asks first. */
  let confirmUninstall = $state.raw<InstalledPlugin>();
  let spec = $state("");
  let typing = $state(false);
  const eng = $derived(engine && { engine });
  const saves = createSwitchSaves<boolean, PluginWriteResult>();
  const rowId = (p: InstalledPlugin) => `${p.id}:${p.scope}`;
  /** A save of another project or Engine never marks a row here. */
  const keyOf = (p: InstalledPlugin) => `${engine ?? ""}\0${cwd}\0${rowId(p)}`;
  const gaps = $derived(config?.gaps ?? {});
  /** No catalogue (OpenCode): the user types a package or a path. */
  const typed = $derived(!!gaps.pluginCatalog);
  const scopes = $derived(config ? INSTALL_SCOPES.filter((s) => config.pluginRemoveScopes?.includes(s.scope)) : INSTALL_SCOPES);
  const marketKey = (m: MarketplaceInfo) => `${m.name}\0${m.path ?? ""}`;
  /** Names the plugins that go, at most five. */
  const removeQuestion = ({ name, uninstalls }: MarketplaceInfo) => {
    if (!uninstalls) return t("session.pluginsDialog.removeConfirm", { name });
    if (!uninstalls.length) return t("session.pluginsDialog.removeNone", { name });
    const plugins = uninstalls.slice(0, 5).join(", ");
    return uninstalls.length > 5 ? t("session.pluginsDialog.removeMany", { name, plugins, count: uninstalls.length - 5 }) : t("session.pluginsDialog.removeNamed", { name, plugins });
  };
  /** Rows of the available list of an Engine with its own dialog: a marketplace can have thousands, and the search finds the others. */
  const ROWS_MAX = 200;

  let sent = 0;
  /** Lists plugins and marketplaces (one CLI call each) and the MCP status for the chips; a newer answer wins. */
  const load = async () => {
    const n = ++sent;
    // The chips need the servers of Claude plugins; an Engine with its own dialog lists none.
    const mcp = config ? Promise.resolve(undefined) : request<McpListResult>({ type: "mcp.list", cwd, ...(sessionId && { sessionId }) }).catch(() => undefined);
    try {
      const r = await request<PluginsListResult>({ type: "plugins.list", cwd, ...eng, ...(browsing && { available: true }) });
      if (n !== sent) return;
      installed = r.installed;
      for (const p of r.installed) saves.seen(keyOf(p), p.enabled);
      available = r.available;
      errors = r.errors ?? [];
      off = r.off;
      marketplaces = r.marketplaces;
      loadError = undefined;
    } catch (e) {
      if (n === sent) loadError = (e as Error).message;
    } finally {
      if (n === sent) loading = false;
    }
    const m = await mcp;
    if (m && n === sent) servers = m.servers;
  };
  const refresh = async () => {
    refreshing = true;
    await load();
    refreshing = false;
  };

  // The app rebuilds the whole props object on any change (lazy-dialog.svelte): effects watch these, which change only with their value.
  const scope = $derived(open ? JSON.stringify([cwd, sessionId, engine]) : undefined);
  const rev = $derived(changed);
  $effect(() => {
    if (!scope) return;
    untrack(() => {
      tab = "plugins";
      loading = true;
      installed = [];
      available = [];
      browsing = false;
      errors = [];
      off = undefined;
      marketplaces = [];
      search = "";
      picking = undefined;
      notice = undefined;
      error = undefined;
      failure = undefined;
      failedReload = undefined;
      confirmRemove = undefined;
      saves.clearNotes();
      void load();
    });
  });
  // The folder was reloaded (config.changed): the saved-for-later text no longer holds.
  $effect(() => {
    const c = rev;
    untrack(() => {
      if (!open || !c) return;
      if (notice === t("session.pluginsDialog.savedLater")) notice = undefined;
      void load();
    });
  });

  /** The Install button can be far below the error. */
  let errorLine = $state<HTMLElement>();
  $effect(() => {
    if (error && config && !typed) errorLine?.scrollIntoView?.({ block: "nearest" });
  });

  const clear = () => ((error = undefined), (notice = undefined));
  const afterReload = (reload?: ReloadResult) => {
    if (reload?.failed.length) failedReload = reload.failed;
  };
  /** A write that answers PluginWriteResult: the error line on failure, the reload-failed dialog, then a fresh list. */
  const write = async (msg: Request): Promise<boolean> => {
    clear();
    let done = false;
    try {
      const r = await request<PluginWriteResult>(msg);
      afterReload(r.reload);
      if (r.applied === false) notice = t("session.pluginsDialog.savedLater");
      if (r.notice) notice = r.notice;
      done = true;
    } catch (e) {
      error = (e as Error).message;
    }
    await refresh();
    return done;
  };
  /** The install box of an Engine without a catalog: the typed npm package or path goes into the project's plugin list. */
  async function addSpec() {
    const v = spec.trim();
    if (!v || typing) return;
    typing = true;
    try {
      // A refused entry stays typed, so it can be corrected.
      if (await write({ type: "plugins.install", cwd, ...eng, pluginId: v, scope: "project" })) spec = "";
    } finally {
      typing = false;
    }
  }
  const install = async (p: AvailablePlugin, scope: string) => {
    picking = undefined;
    installing = p.pluginId;
    try {
      await write({ type: "plugins.install", cwd, ...eng, pluginId: p.pluginId, scope: scope as never, ...(p.handle && { handle: p.handle }) });
    } finally {
      installing = undefined;
    }
  };
  // Uninstall of a plugin waits for its own request, so a double click sends one.
  const busy = new Set<string>();
  type Pending = { id: string; what: "uninstalling" };
  let pending = $state.raw<Pending[]>([]);
  const pendingOf = (id: string) => pending.find((x) => x.id === id)?.what;
  const loc = localeRune(); // the @web/plugins.ts helpers read the language without a rune: the template re-runs them on a change
  const pend = async (id: string, what: Pending["what"], msg: Request) => {
    if (busy.has(id)) return;
    busy.add(id);
    pending = [...pending, { id, what }];
    try {
      await write(msg);
    } finally {
      busy.delete(id);
      pending = pending.filter((x) => x.id !== id);
    }
  };
  /** The switch changes at the click; the save runs behind it. */
  function setEnabled(p: InstalledPlugin, enabled: boolean) {
    clear();
    const msg = { type: "plugins.setEnabled", cwd, ...eng, pluginId: p.id, enabled } as const;
    const key = keyOf(p);
    void saves.set(key, { value: enabled, save: () => request<PluginWriteResult>(msg), done: (value, r) => saved(p, key, value, r) });
  }
  function saved(p: InstalledPlugin, key: string, enabled: boolean, r: SaveResult<PluginWriteResult>) {
    const text = r.ok ? "" : t("session.configDialog.switchFailed", { name: p.id, error: r.error.message });
    if (!open || key !== keyOf(p)) return void (r.ok || onNotice?.(text));
    if (r.ok) {
      afterReload(r.reply.reload);
      if (r.reply.applied === false) notice = t("session.pluginsDialog.savedLater");
      installed = installed.map((x) => (rowId(x) === rowId(p) ? { ...x, enabled } : x));
      // `load()` drops the answer of an older list request.
      return void load();
    }
    // `load()` drops the note if the save had arrived all the same (the connection dropped before the reply).
    saves.note(key, { kind: "error", text, wanted: mayHaveSaved(r.error) ? enabled : undefined });
    void load();
  }
  const uninstall = (p: InstalledPlugin) => pend(p.id, "uninstalling", { type: "plugins.uninstall", cwd, ...eng, pluginId: p.id, scope: p.scope });

  async function update(p: InstalledPlugin) {
    if (updating) return;
    clear();
    failure = undefined;
    updating = p.id;
    try {
      const r = await request<PluginUpdateResult>({ type: "plugins.update", cwd, ...eng, pluginId: p.id, scope: p.scope });
      if (r.outcome === "failed") {
        // A "turned off" answer for a plugin that is on is the generic failure (the extension's rule).
        failure = { plugin: p, kind: r.kind === "disabled" && p.enabled ? "other" : r.kind, message: r.message };
        return;
      }
      if (r.reload) afterReload(r.reload);
      else if (r.message) notice = updateNotice(p.id, r.message);
      await refresh();
    } catch (e) {
      failure = { plugin: p, kind: "other", message: (e as Error).message };
    } finally {
      updating = undefined;
    }
  }
  async function onFailure(action: FailureAction, f: Failure) {
    if (action === "copy") return void navigator.clipboard?.writeText(f.message.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim());
    failure = undefined;
    try {
      if (action === "refreshList") return void (await refresh());
      if (action === "refreshMarketplace") await request({ type: "marketplace.update", cwd, name: marketplaceOf(f.plugin.id) });
      if (action === "enableAndUpdate") afterReload((await request<PluginWriteResult>({ type: "plugins.setEnabled", cwd, pluginId: f.plugin.id, enabled: true })).reload);
    } catch (e) {
      failure = { ...f, kind: "other", message: (e as Error).message };
      return;
    }
    await update(f.plugin);
  }
  const restart = async (ids: string[]) => {
    clear();
    failedReload = undefined;
    const done: string[] = [];
    let failed: string | undefined;
    for (const id of ids)
      try {
        await request({ type: "plugins.restart", cwd, sessionId: id });
        done.push(id);
      } catch (e) {
        failed ??= (e as Error).message;
      }
    if (done.length) onRestarted(done);
    if (failed) error = failed;
    else onClose();
  };
  const retryReload = async () => {
    const was = failedReload;
    failedReload = undefined;
    try {
      afterReload(await request<ReloadResult>({ type: "plugins.reload", cwd }));
    } catch {
      failedReload = was;
    }
  };

  async function addMarketplace() {
    const s = source.trim();
    if (!s || adding) return;
    clear();
    adding = true;
    try {
      const r = await request<MarketplaceWriteResult>({ type: "marketplace.add", cwd, ...eng, source: s });
      source = "";
      notice = r?.notice;
      await refresh();
    } catch (e) {
      error = t("session.pluginsDialog.addFailed", { error: (e as Error).message });
    } finally {
      adding = false;
    }
  }
  async function removeMarketplace(name: string) {
    if (removing) return;
    confirmRemove = undefined;
    removing = name;
    await write({ type: "marketplace.remove", cwd, ...eng, name });
    removing = undefined;
  }
  const refreshMarketplace = async (name: string) => {
    clear();
    updatingMarketplace = name;
    try {
      notice = (await request<MarketplaceWriteResult>({ type: "marketplace.update", cwd, ...eng, name }))?.notice;
    } catch (e) {
      error = (e as Error).message;
    }
    updatingMarketplace = undefined;
    await refresh();
  };

  /** An Engine with its own dialog removes only the rows of the scope its Uninstall writes (the project's plugin list). */
  const removable = (p: InstalledPlugin) => !config || (config.pluginRemoveScopes ?? ["project"]).some((x) => x === p.scope);
  const view = $derived(
    installed.map((p) => {
      const enabled = saves.wanted.get(keyOf(p));
      return enabled === undefined ? p : { ...p, enabled };
    }),
  );
  const shown = $derived(filterAvailable(available, search));
  // Install and update clone from git and can take minutes: the dialog says what it waits for and holds the other writes.
  const working = $derived(!!(installing || updating || typing));
  const tabs = $derived(
    (
      [
        ["plugins", t("session.pluginsDialog.tabPlugins"), installed.length],
        ["marketplaces", t("session.pluginsDialog.tabMarketplaces"), marketplaces.length],
      ] as const
    ).filter(([id]) => id === "plugins" || !gaps.marketplaces),
  );
  const failureView = $derived((loc.locale, failure && failureDialog(failure.kind, failure.plugin.id)));
</script>

{#snippet status(text: string)}
  <p class="text-muted-foreground text-sm">{text}</p>
{/snippet}

{#snippet lines()}
  {#if working}
    <p role="status" class="text-muted-foreground text-sm" data-testid="plugins-installing">
      {installing ? t("session.pluginsDialog.installing", { name: installing }) : typing ? t("session.pluginsDialog.installing", { name: spec.trim() }) : t("session.pluginsDialog.updating", { name: updating! })}
    </p>
  {/if}
  {#if error}<div class="flex flex-col" bind:this={errorLine}><Banner kind="error">{error}</Banner></div>{/if}
  {#if notice}<Banner kind="success">{notice}</Banner>{/if}
{/snippet}

{#snippet pluginsTab()}
  {#if loading}
    {@render status(t("session.pluginsDialog.loading"))}
  {:else if adding}
    {@render status(t("session.pluginsDialog.addingMarketplace"))}
  {:else if loadError}
    <Banner kind="error">{t("session.pluginsDialog.loadFailed", { error: loadError })}</Banner>
  {:else if off}
    <Banner kind="warning">{off}</Banner>
  {:else if !config && !installed.length && !shown.length && !search}
    {@render status(t("session.pluginsDialog.none"))}
  {:else}
    {@render lines()}
    {#if typed}
      <div class="flex flex-col gap-1.5">
        <div class="flex gap-2">
          <input
            type="text"
            bind:value={spec}
            onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && void addSpec()}
            placeholder={t("session.pluginsDialog.specPlaceholder")}
            aria-label={t("session.pluginsDialog.specPlaceholder")}
            autocomplete="off"
            spellcheck={false}
            class="h-9 min-w-0 flex-1 rounded-md bg-secondary/60 px-3 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary max-md:h-11 max-md:text-base"
            data-testid="plugins-spec"
          />
          <Button class="h-9 max-md:h-11" disabled={!spec.trim() || working} onclick={() => void addSpec()}>
            {t("session.pluginsDialog.specAdd")}
          </Button>
        </div>
        <p class="text-muted-foreground text-xs leading-4" data-testid="plugins-gaps">
          {[gaps.pluginCatalog, gaps.pluginSwitch, gaps.pluginUpdate, gaps.pluginStatus, gaps.marketplaces].filter(Boolean).join(" ")}
        </p>
        <p class="text-muted-foreground text-xs leading-4">{t("session.pluginsDialog.specHint")}</p>
      </div>
    {/if}
    {#if typed && !installed.length}{@render status(t("session.pluginsDialog.noneOpenCode"))}{/if}
    {#if !typed && (browsing || !config?.pluginListUpdates)}
      <label class="relative flex items-center">
        <SearchIcon class="pointer-events-none absolute left-3 size-4 text-faint" aria-hidden="true" />
        <input
          type="text"
          bind:value={search}
          placeholder={t("session.pluginsDialog.search")}
          aria-label={t("session.pluginsDialog.search")}
          autocomplete="off"
          spellcheck={false}
          class="h-9 w-full rounded-md bg-secondary/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary max-md:h-11 max-md:text-base"
          data-testid="plugins-search"
        />
      </label>
    {/if}
    {#if installed.length > 0}
      <Section title={t("session.pluginsDialog.installed")}>
        {#each view as p (rowId(p))}
          {@const pend = pendingOf(p.id)}
          {@const saving = saves.wanted.has(keyOf(p))}
          {@const note = saves.notes.get(keyOf(p))}
          <!-- A save names no scope: the other row of the same plugin waits for it. -->
          {@const otherSaving = !saving && view.some((x) => x.id === p.id && saves.wanted.has(keyOf(x)))}
          <li class="rounded-md hover:bg-secondary/50" data-testid="plugin-installed">
            <div class="flex min-h-11 items-start gap-3 px-3 py-2">
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <div class="flex min-w-0 items-center gap-2 font-medium text-[13px]">
                {#if !gaps.pluginStatus}<span aria-hidden="true" class={cn("size-2 shrink-0 rounded-full", p.enabled ? "bg-success" : "bg-faint/50")} data-testid="plugin-dot"></span>{/if}
                <span class="min-w-0 [overflow-wrap:anywhere]">{p.id}</span>
              </div>
              {#if p.description}<p class="text-muted-foreground text-xs leading-4 [overflow-wrap:anywhere]">{p.description}</p>{/if}
              {#if p.mcpServers?.length}
                <div class="flex flex-wrap gap-1">
                  {#each p.mcpServers as s (s)}
                    {@const c = (loc.locale, chipOf(p.id, s, servers))}
                    <span title={c.title} class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground text-xs ring-1 ring-border" data-testid="plugin-mcp">
                      <span aria-hidden="true" class={cn("size-1.5 rounded-full", CHIP[c.status] ?? "bg-faint/50")}></span>
                      {s}
                    </span>
                  {/each}
                </div>
              {/if}
              {#if config && !removable(p) && gaps.pluginRemoveScope}<p class="text-muted-foreground text-xs leading-4" data-testid="plugin-remove-gap">{gaps.pluginRemoveScope}</p>{/if}
            </div>
            <div class="flex shrink-0 items-center gap-1">
              {#if pend}
                <span role="status" class="text-muted-foreground text-xs" data-testid="plugin-pending">
                  {t("session.pluginsDialog.uninstalling")}
                </span>
              {/if}
              {#if !gaps.pluginSwitch}
                <Switch on={p.enabled} label={t("session.pluginsDialog.enable", { name: p.id })} held={working || !!pend || otherSaving} {saving} onToggle={(on) => setEnabled(p, on)} />
              {/if}
              {#if p.updatable}
                <IconButton label={updating === p.id ? t("session.pluginsDialog.updatingShort") : t("session.pluginsDialog.update")} title={updating === p.id ? t("session.pluginsDialog.updatingShort") : t("session.pluginsDialog.updateTitle")} disabled={working || saving || otherSaving} onClick={() => void update(p)}>
                  <RefreshCwIcon class={cn(updating === p.id && "motion-safe:animate-spin")} />
                </IconButton>
              {/if}
              {#if removable(p)}
                <IconButton
                  label={pend === "uninstalling" ? t("session.pluginsDialog.uninstalling") : t("session.pluginsDialog.uninstallLabel", { name: p.id })}
                  title={pend === "uninstalling" ? t("session.pluginsDialog.uninstalling") : t("session.pluginsDialog.uninstall")}
                  disabled={working || !!pend || saving || otherSaving}
                  onClick={() => (typed && p.scope === "user" ? (confirmUninstall = p) : void uninstall(p))}
                >
                  <Trash2Icon />
                </IconButton>
              {/if}
            </div>
            </div>
            {#if note}<RowNoteLine {note} />{/if}
          </li>
        {/each}
      </Section>
    {/if}
    {#if !typed && config?.pluginListUpdates && !browsing}
      <div class="flex flex-col items-start gap-1.5">
        <Button variant="secondary" class="max-md:h-11" disabled={working} onclick={() => ((browsing = true), void refresh())} data-testid="plugins-browse">{t("session.pluginsDialog.browse")}</Button>
        <p class="text-muted-foreground text-xs leading-4">{config.pluginListUpdates}</p>
      </div>
    {/if}
    {#if config && !typed && gaps.pluginUpdate && installed.length > 0}<p class="text-muted-foreground text-xs leading-4" data-testid="plugins-gaps">{gaps.pluginUpdate}</p>{/if}
    {#if refreshing && !available.length && (browsing || !config?.pluginListUpdates)}{@render status(t("session.pluginsDialog.loadingAvailable"))}{/if}
    {#if shown.length > 0}
      <Section title={t("session.pluginsDialog.available")}>
        {#each config ? shown.slice(0, ROWS_MAX) : shown as p (p.pluginId)}
          <li class="flex min-h-11 flex-wrap items-start gap-3 rounded-md px-3 py-2 hover:bg-secondary/50" data-testid="plugin-available">
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <div class="flex flex-wrap items-baseline gap-x-2">
                <span class="min-w-0 font-medium text-[13px] [overflow-wrap:anywhere]">{p.name}</span>
                {#if p.installCount > 0}<span class="text-muted-foreground text-xs">{t("session.pluginsDialog.installs", { n: (loc.locale, formatInstalls(p.installCount)) })}</span>{/if}
              </div>
              {#if p.description}<p class="text-muted-foreground text-xs leading-4 [overflow-wrap:anywhere]">{p.description}</p>{/if}
              <p class={cn("flex items-center gap-1 text-muted-foreground text-xs", p.marketplaceSource && "flex-wrap gap-y-0")}>
                <span class="min-w-0 [overflow-wrap:anywhere]">{t("session.pluginsDialog.from", { name: p.marketplaceName })}</span>{#if p.marketplaceSource}<span class="min-w-0 break-all" data-testid="plugin-marketplace">({p.marketplaceSource})</span>{/if}
                {#if p.official}<Official />{/if}
              </p>
              {#if p.sourceUrl || p.source}
                <p class="min-w-0 break-all text-muted-foreground text-xs">
                  {t("session.pluginsDialog.source")}{" "}
                  {#if p.sourceUrl}
                    <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" class="underline-offset-4 hover:text-foreground hover:underline">
                      {p.sourceUrl}
                    </a>
                  {/if}
                  {p.source}
                </p>
              {/if}
              {#if picking === p.pluginId}
                <div class="mt-1 flex flex-col gap-1.5" data-testid="plugin-scopes">
                  <p class="rounded-md bg-warning/10 px-3 py-2 text-xs leading-4">{(loc.locale, config ? t("session.pluginsDialog.trust") : trustWarning())}</p>
                  {#each scopes as s (s.scope)}
                    <button
                      type="button"
                      onclick={() => void install(p, s.scope)}
                      class="flex min-h-11 flex-col items-start gap-0.5 rounded-md px-3 py-2 text-left outline-none ring-1 ring-border hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span class="font-medium text-[13px]">{s.label}</span>
                      <span class="text-muted-foreground text-xs">{s.description}</span>
                    </button>
                  {/each}
                  <button type="button" onclick={() => (picking = undefined)} class="self-start text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline max-md:min-h-11">
                    {t("session.pluginsDialog.cancel")}
                  </button>
                </div>
              {/if}
            </div>
            {#if picking !== p.pluginId}
              <Button size="sm" class="shrink-0 max-md:h-11" disabled={working} onclick={() => (picking = p.pluginId)}>
                {t("session.pluginsDialog.install")}
              </Button>
            {/if}
          </li>
        {/each}
      </Section>
      {#if config && shown.length > ROWS_MAX}<p class="px-3 text-muted-foreground text-xs leading-4" data-testid="plugins-more">{t("session.pluginsDialog.more", { shown: ROWS_MAX, total: shown.length })}</p>{/if}
    {/if}
    {#if search && !shown.length}{@render status(t("session.pluginsDialog.noMatch"))}{/if}
    {#if browsing && !refreshing && !available.length}{@render status(t("session.pluginsDialog.nothingToInstall"))}{/if}
    {@render unreadable()}
  {/if}
{/snippet}

{#snippet unreadable()}
  {#if errors.length}
    <ul class="flex flex-col gap-1 text-[13px] text-muted-foreground" data-testid="plugins-errors">
      {#each errors as e (e.path)}<li class="[overflow-wrap:anywhere]"><span class="font-mono">{e.path}</span>: {e.message}</li>{/each}
    </ul>
  {/if}
{/snippet}

{#snippet marketplacesTab()}
  {#if loading}
    {@render status(t("session.pluginsDialog.loadingMarketplaces"))}
  {:else if loadError}
    <Banner kind="error">{t("session.pluginsDialog.marketplacesFailed", { error: loadError })}</Banner>
  {:else}
    {#if error}<Banner kind="error">{error}</Banner>{/if}
    {#if notice}<Banner kind="success">{notice}</Banner>{/if}
    {#if updatingMarketplace && config}<p role="status" class="text-muted-foreground text-sm">{t("session.pluginsDialog.updating", { name: updatingMarketplace })}</p>{/if}
    <div class="flex gap-2">
      <input
        type="text"
        bind:value={source}
        onkeydown={(e) => e.key === "Enter" && !isImeKey(e) && void addMarketplace()}
        placeholder={t("session.pluginsDialog.sourcePlaceholder")}
        aria-label={t("session.pluginsDialog.sourcePlaceholder")}
        autocomplete="off"
        spellcheck={false}
        class="h-9 min-w-0 flex-1 rounded-md bg-secondary/60 px-3 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary max-md:h-11 max-md:text-base"
        data-testid="marketplace-source"
      />
      <Button class="h-9 max-md:h-11" disabled={!source.trim() || adding} onclick={() => void addMarketplace()}>
        {adding ? t("session.pluginsDialog.adding") : t("session.pluginsDialog.add")}
      </Button>
    </div>
    {#if !marketplaces.length}
      {@render status(t("session.pluginsDialog.noMarketplaces"))}
    {:else}
      <ul class="flex flex-col gap-px">
        {#each marketplaces as m, i (config ? i : marketKey(m))}
          {@const link = marketplaceLink(m)}
          <li class="flex min-h-11 flex-wrap items-center gap-3 rounded-md px-3 py-2 hover:bg-secondary/50" data-testid="marketplace-row">
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-1 font-medium text-[13px]">
                <span class="min-w-0 [overflow-wrap:anywhere]">{m.name}</span>
                {#if m.official}<Official />{/if}
              </span>
              <span class="min-w-0 break-all text-muted-foreground text-xs">
                {#if link}
                  <a href={link} target="_blank" rel="noopener noreferrer" class="underline-offset-4 hover:text-foreground hover:underline">
                    {(loc.locale, marketplaceText(m))}
                  </a>
                {:else}
                  {(loc.locale, marketplaceText(m))}
                {/if}
              </span>
              {#if m.removeGap}<span class="text-muted-foreground text-xs leading-4">{m.removeGap}</span>{/if}
            </div>
            <div class="flex shrink-0 items-center gap-1">
              {#if m.updatable !== false}
                <IconButton label={config ? t("session.pluginsDialog.updateMarketplace") : t("session.pluginsDialog.refreshMarketplace")} disabled={!!config && !!updatingMarketplace} onClick={() => void refreshMarketplace(m.name)}>
                  <RefreshCwIcon />
                </IconButton>
              {/if}
              {#if !m.removeGap}<IconButton label={removing === m.name ? t("session.pluginsDialog.removing") : t("session.pluginsDialog.removeMarketplace")} disabled={!!removing || (!!config && (working || !!updatingMarketplace))} onClick={() => (confirmRemove = m.name)}>
                <Trash2Icon />
              </IconButton>{/if}
            </div>
            <!-- Removing a marketplace uninstalls its plugins, so it asks first. -->
            {#if confirmRemove === m.name && !m.removeGap}
              <div class="flex w-full flex-wrap items-center gap-2" data-testid="marketplace-remove-confirm">
                <span class="min-w-0 text-sm [overflow-wrap:anywhere]">{(loc.locale, removeQuestion(m))}</span>
                <Button variant="destructive" class="max-md:h-11" {@attach focusOnMount} onclick={() => void removeMarketplace(m.name)}>
                  {t("session.pluginsDialog.remove")}
                </Button>
                <Button variant="secondary" class="max-md:h-11" onclick={() => (confirmRemove = undefined)}>
                  {t("session.pluginsDialog.cancel")}
                </Button>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {@render unreadable()}
  {/if}
{/snippet}

<ConfigDialog title={t("session.pluginsDialog.title")} {open} {onClose} busy={!!removing} testId="plugins-dialog">
  {#if reloadFailed && sessionId}
    <div role="status" class="flex flex-wrap items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm" data-testid="plugins-restart-banner">
      <span class="flex-1">{t("session.pluginsDialog.restartBanner")}</span>
      <Button size="sm" class="max-md:h-11" onclick={() => void restart([sessionId])}>
        {t("session.pluginsDialog.restart")}
      </Button>
    </div>
  {/if}
  <div role="tablist" aria-label={t("session.pluginsDialog.title")} class="flex gap-1 border-b pb-2">
    {#each tabs as [id, label, count] (id)}
      <button
        type="button"
        role="tab"
        aria-selected={tab === id}
        onclick={() => (clear(), (tab = id))}
        class={cn(
          "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11",
          tab === id && "bg-secondary text-foreground",
        )}
        data-testid={`plugins-tab-${id}`}
      >
        {label}
        {#if count > 0}<span class="rounded bg-background px-1 font-medium text-[11px] text-muted-foreground ring-1 ring-border">{count}</span>{/if}
      </button>
    {/each}
  </div>
  <div role="tabpanel" class="flex flex-col gap-3">
    {#if tab === "plugins" || gaps.marketplaces}{@render pluginsTab()}{:else}{@render marketplacesTab()}{/if}
  </div>
  {#if confirmUninstall}
    {@const target = confirmUninstall}
    <SmallDialog title={t("session.pluginsDialog.uninstallGlobalTitle", { name: target.id })} message={t("session.pluginsDialog.uninstallGlobalMessage")} close={t("session.pluginsDialog.cancel")} onClose={() => (confirmUninstall = undefined)} testId="plugin-uninstall-confirm">
      <Button class="max-md:h-11" onclick={() => {
          const p = target;
          confirmUninstall = undefined;
          void uninstall(p);
        }}>
        {t("session.pluginsDialog.uninstall")}
      </Button>
    </SmallDialog>
  {/if}
  {#if failure && failureView}
    {@const f = failure}
    <SmallDialog title={failureView.title} message={failureView.message} close={failureView.close} closePrimary={!failureView.actions.length} onClose={() => (failure = undefined)} testId="plugins-update-failure">
      {#each failureView.actions as a, i (a.label)}
        <Button variant={i === 0 ? "default" : "secondary"} class="max-md:h-11" onclick={() => void onFailure(a.action, f)}>
          {a.label}
        </Button>
      {/each}
    </SmallDialog>
  {/if}
  {#if failedReload}
    {@const ids = failedReload}
    <SmallDialog title={t("session.pluginsDialog.reloadTitle")} message={t("session.pluginsDialog.reloadFailed")} close={t("session.pluginsDialog.cancel")} onClose={() => (failedReload = undefined)} testId="plugins-reload-failed">
      <Button class="max-md:h-11" onclick={() => void retryReload()}>
        {t("session.pluginsDialog.tryAgain")}
      </Button>
      <Button variant="secondary" class="max-md:h-11" onclick={() => void restart(ids)}>
        {t("session.pluginsDialog.restart")}
      </Button>
    </SmallDialog>
  {/if}
</ConfigDialog>
