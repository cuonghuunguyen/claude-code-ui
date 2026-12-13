<script lang="ts">
  // "Manage addons" dialog (/addons; docs/spec.md "Frontend" › Addons dialog, ADR 0006): install from git or a local folder, approval card
  // with the declared capabilities, enable, update check, uninstall, renderer conflicts and the per-addon log. State lives on the daemon (Hub).
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { untrack } from "svelte";
  import { capabilityDiff, rendererConflicts, sourceText, type AddonCandidate, type AddonInfo, type AddonLogEntry, type AddonSource, type AddonUpdateCheck, type AddonsListResult } from "@web/addons.ts";
  import { PREVIEW_HASH } from "@web/addon-preview-route.ts";
  import type { Request } from "@web/client.ts";
  import { isImeKey } from "@web/ime.ts";
  import { cn } from "@web/lib/utils";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import Switch from "@/components/app/switch.svelte";
  import { Button } from "@/components/ui/button";
  import { focusOnMount } from "@/lib/focus-on-mount";
  import { t } from "@/lib/runes/i18n.svelte";
  import Caps from "./addons-dialog-caps.svelte";
  import Description from "./addons-dialog-description.svelte";

  const KINDS = ["git", "local"] as const;
  type GitSource = { kind: "git"; url: string; ref?: string };
  const withPath = (s: GitSource, path: string) => (path ? { ...s, path } : s);
  const INPUT = "h-9 w-full rounded-md bg-secondary/60 px-3 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary max-md:h-11 max-md:text-base";

  /** `changed`: bumped on `config.changed` kind addons. `log`: the addon logs of this browser (`log` calls and refused calls), by addon. */
  interface Props {
    open: boolean;
    changed?: number;
    log?: Map<string, AddonLogEntry[]>;
    onClearLog?: (name: string) => void;
    request: <T>(msg: Request) => Promise<T>;
    onClose: () => void;
  }
  let { open, changed = 0, log, onClearLog, request, onClose }: Props = $props();

  let loading = $state(true);
  let loadError = $state<string>();
  let list = $state.raw<AddonsListResult>({ addons: [], picks: {} });
  let kind = $state<"git" | "local">("git");
  let url = $state("");
  let ref = $state("");
  let path = $state("");
  let installing = $state(false);
  let error = $state<string>();
  let notice = $state<string>();
  /** The addon just installed: its approval card shows instead of its row. */
  let fresh = $state<string>();
  let checks = $state.raw<Record<string, AddonUpdateCheck>>({});
  let confirmRemove = $state<string>();
  let working = $state<string>();
  /** A git repository with several addons: the picker (`pick.source` is the repository without a path). */
  let pick = $state.raw<{ source: GitSource; items: AddonCandidate[] }>();
  let checked = $state.raw<Set<string>>(new Set());
  let failures = $state.raw<Record<string, string>>({});

  let sent = 0;
  const load = async () => {
    const n = ++sent;
    try {
      const r = await request<AddonsListResult>({ type: "addons.list" });
      if (n !== sent) return;
      list = r;
      loadError = undefined;
    } catch (e) {
      if (n === sent) loadError = (e as Error).message;
    } finally {
      if (n === sent) loading = false;
    }
  };
  $effect(() => {
    if (!open) return;
    untrack(() => {
      loading = true;
      error = undefined;
      notice = undefined;
      fresh = undefined;
      checks = {};
      confirmRemove = undefined;
      void load();
    });
  });
  $effect(() => {
    const c = changed;
    untrack(() => void (open && c && load()));
  });
  $effect(() => {
    void [url, ref, kind, open];
    untrack(() => {
      pick = undefined;
      checked = new Set();
      failures = {};
    });
  });

  /** One write at a time: the buttons wait for it; the list is read again after. */
  async function act<T>(name: string, msg: Request, then?: (r: T) => void) {
    if (working) return;
    error = undefined;
    notice = undefined;
    working = name;
    try {
      const r = await request<T>(msg); // not `then?.(await …)`: optional call skips its arguments
      then?.(r);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      working = undefined;
    }
    await load();
  }
  async function install() {
    if (installing || !(kind === "git" ? url.trim() : path.trim())) return;
    error = undefined;
    notice = undefined;
    installing = true;
    try {
      if (kind === "local") await installOne({ kind: "local", path: path.trim() });
      else {
        const source: GitSource = { kind: "git", url: url.trim(), ...(ref.trim() && { ref: ref.trim() }) };
        const found = await request<AddonCandidate[]>({ type: "addons.discover", source });
        if (found.length === 0) error = t("addons.noneFound");
        else if (found.length === 1) await installOne(withPath(source, found[0]!.path));
        else (pick = { source, items: found }, checked = new Set(), failures = {});
      }
    } catch (e) {
      error = (e as Error).message;
    } finally {
      installing = false;
    }
    await load();
  }
  async function installOne(source: AddonSource) {
    const a = await request<AddonInfo>({ type: "addons.install", source });
    fresh = a.name;
    url = "";
    ref = "";
    path = "";
  }
  /** The checked candidates one after the other; a failure is shown on its row and the rest go on. */
  async function installSelected() {
    if (!pick || installing || checked.size === 0) return;
    error = undefined;
    notice = undefined;
    installing = true;
    const failed: Record<string, string> = {};
    const left: AddonCandidate[] = [];
    let ok = 0;
    let last: string | undefined;
    for (const c of pick.items) {
      if (!checked.has(c.path)) {
        left.push(c);
        continue;
      }
      try {
        last = (await request<AddonInfo>({ type: "addons.install", source: withPath(pick.source, c.path) })).name;
        ok++;
      } catch (e) {
        failed[c.path] = (e as Error).message;
        left.push(c);
      }
    }
    failures = failed;
    checked = new Set();
    if (left.length === 0) {
      pick = undefined;
      url = "";
      ref = "";
    } else pick = { source: pick!.source, items: left };
    if (ok === 1) fresh = last;
    else if (ok > 1) notice = t("addons.installedMany", { count: ok });
    installing = false;
    await load();
  }
  const approve = (a: AddonInfo) => act(a.name, { type: "addons.approve", name: a.name, capabilities: a.manifest!.capabilities }, () => (fresh = undefined));
  const uninstall = (name: string) => (
    (confirmRemove = undefined),
    act(name, { type: "addons.uninstall", name }, () => {
      if (fresh === name) fresh = undefined;
      const { [name]: _, ...rest } = checks;
      checks = rest;
    })
  );
  const check = (name: string) =>
    act<AddonUpdateCheck>(name, { type: "addons.checkUpdate", name }, (r) => (r.latest === r.current ? (notice = t("addons.upToDate", { name })) : (checks = { ...checks, [name]: r })));
  const update = (c: AddonUpdateCheck) =>
    act(c.name, { type: "addons.update", name: c.name, sha: c.latest }, () => {
      const { [c.name]: _, ...rest } = checks;
      checks = rest;
    });

  const submitOnEnter = (e: KeyboardEvent) => e.key === "Enter" && !isImeKey(e) && (e.preventDefault(), void install());
  const conflicts = $derived(rendererConflicts(list.addons));
  const freshAddon = $derived(list.addons.find((a) => a.name === fresh && a.state === "needs_approval" && a.manifest));
  const rows = $derived(list.addons.filter((a) => a !== freshAddon));
  const rendererText = (r: { fence: string } | { tool: string }) => ("fence" in r ? `\`\`\`${r.fence}` : r.tool);
</script>

{#snippet heading(text: string)}
  <h4 class="mt-2 text-[13px] text-muted-foreground">{text}</h4>
{/snippet}

{#snippet card(a: AddonInfo)}
  {@const m = a.manifest!}
  <section class="flex flex-col gap-1 rounded-lg border p-3" data-testid="addons-approve-card" aria-label={t("addons.approveTitle", { name: a.name })}>
    <h3 class="font-medium text-[14px]">{t("addons.approveTitle", { name: a.name })}</h3>
    <p class="text-muted-foreground text-xs">{[t("addons.version", { version: m.version }), m.description].filter(Boolean).join(" · ")}</p>
    <p class="text-muted-foreground text-xs [overflow-wrap:anywhere]">{sourceText(a)}</p>
    <p class="text-sm">{t("addons.approveNote")}</p>
    {@render heading(t("addons.capabilities"))}
    <Caps caps={m.capabilities} />
    {#if m.themes.length > 0}
      {@render heading(t("addons.themes"))}
      <p class="text-sm">{m.themes.map((x) => x.name).join(", ")}</p>
    {/if}
    {#if m.views.length > 0}
      {@render heading(t("addons.views"))}
      <p class="text-sm">{m.views.map((v) => `${v.title} (${t(`addons.kind.${v.kind}`)})`).join(", ")}</p>
    {/if}
    {#if m.commands.length > 0}
      {@render heading(t("addons.commands"))}
      <p class="text-sm">{m.commands.map((c) => `/${a.name}:${c.name}`).join(", ")}</p>
    {/if}
    {#if m.renderers.length > 0}
      {@render heading(t("addons.renderers"))}
      <p class="text-sm">{m.renderers.map(rendererText).join(", ")}</p>
    {/if}
    {#if m.effects?.length}
      {@render heading(t("addons.effects"))}
      <p class="text-sm" data-testid="addons-effects">{[...new Set(m.effects.map((e) => (e.target === "window" ? t("addons.effectWindow") : e.target)))].join(", ")}</p>
    {/if}
    <div class="mt-2 flex flex-wrap gap-2">
      <Button class="max-md:h-11" disabled={!!working} onclick={() => void approve(a)} data-testid="addons-approve">
        {t("addons.approve")}
      </Button>
      <Button variant="secondary" class="max-md:h-11" disabled={!!working} onclick={() => void uninstall(a.name)} data-testid="addons-cancel">
        {t("addons.cancel")}
      </Button>
    </div>
  </section>
{/snippet}

{#snippet row(a: AddonInfo)}
  {@const diff = a.manifest ? capabilityDiff(a.manifest.capabilities, a.approved) : { added: [], removed: [] }}
  {@const entries = log?.get(a.name) ?? []}
  {@const c = checks[a.name]}
  <li class="flex flex-col gap-1 rounded-md px-3 py-2 hover:bg-secondary/50" data-testid="addons-row" data-name={a.name}>
    <div class="flex items-start gap-3">
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex min-w-0 flex-wrap items-center gap-2 font-medium text-[13px]">
          <span class="[overflow-wrap:anywhere]">{a.name}</span>
          {#if a.manifest}<span class="font-normal text-muted-foreground text-xs">{a.manifest.version}</span>{/if}
          <span class={cn("rounded px-1.5 py-0.5 font-normal text-xs ring-1 ring-border", a.state === "error" && "text-destructive", a.state === "needs_approval" && "text-warning")} data-testid="addons-state">
            {t(`addons.state.${a.state}`)}
          </span>
        </div>
        {#if a.manifest?.description}<Description text={a.manifest.description} />{/if}
        <p class="text-muted-foreground text-xs [overflow-wrap:anywhere]">{sourceText(a)}</p>
        {#if a.error}
          <p class="text-destructive text-xs" data-testid="addons-error">{#if a.dev && a.manifest}{`${t("addons.devLastGood")} `}{/if}{a.error}</p>
        {/if}
        {#if a.lint && a.lint.length > 0}
          <section class="flex flex-col gap-1 text-xs" aria-label={t("addons.checks", { count: a.lint.length })} data-testid="addons-checks">
            <h4 class="font-medium text-muted-foreground">{t("addons.checks", { count: a.lint.length })}</h4>
            <ul class="flex flex-col gap-1">
              {#each a.lint as l, i (i)}
                <li class="flex items-start gap-1.5 [overflow-wrap:anywhere]" data-testid="addons-check" data-code={l.code}>
                  <TriangleAlert class="mt-px size-3.5 shrink-0 text-warning" aria-hidden="true" />
                  <span>{t((l.code === "unknown-part" || l.code === "effect-target") && l.suggest ? `addons.lint.${l.code}-suggest` : `addons.lint.${l.code}`, { until: l.until ?? "", file: l.file ?? "", where: l.line ? t("addons.lint.where", { file: l.file ?? "", line: l.line }) : (l.file ?? ""), name: l.name ?? "", suggest: l.suggest ?? "", count: l.count ?? 0 })}</span>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
        {#if a.state === "needs_approval"}
          <div class="flex flex-col gap-1 text-xs" data-testid="addons-diff">
            <p>{t("addons.needsApprovalNote")}</p>
            {#each diff.added as x (`+${x}`)}
              <p class="[overflow-wrap:anywhere]">+ {x}</p>
            {/each}
            {#each diff.removed as x (`-${x}`)}
              <p class="[overflow-wrap:anywhere]">− {x}</p>
            {/each}
            <div>
              <Button size="sm" class="max-md:h-11" disabled={!!working} onclick={() => void approve(a)} data-testid="addons-approve">
                {t("addons.approve")}
              </Button>
            </div>
          </div>
        {/if}
      </div>
      <div class="flex shrink-0 items-center gap-1">
        {#if a.state === "enabled" || a.state === "disabled"}
          <Switch on={a.state === "enabled"} label={t("addons.enable", { name: a.name })} held={!!working} onToggle={(enabled) => void act(a.name, { type: "addons.setEnabled", name: a.name, enabled })} testId="addons-enabled" text={t("addons.enableText")} />
        {/if}
        {#if a.state === "enabled"}
          <Button variant="ghost" size="sm" class="text-muted-foreground max-md:h-11" aria-label={t("addons.previewLabel", { name: a.name })} onclick={() => ((location.hash = PREVIEW_HASH), onClose())} data-testid="addons-preview">
            {t("addons.preview")}
          </Button>
        {/if}
        {#if a.source.kind === "local"}
          <Switch on={!!a.dev} label={t("addons.dev", { name: a.name })} held={!!working} onToggle={(dev) => void act(a.name, { type: "addons.setDev", name: a.name, dev })} testId="addons-dev" text={t("addons.devText")} />
        {/if}
        {#if a.source.kind === "git" && (a.state !== "error" || !!a.manifest)}
          <Button variant="ghost" size="sm" class="text-muted-foreground max-md:h-11" disabled={!!working} onclick={() => void check(a.name)} data-testid="addons-check-update">
            {t("addons.checkUpdate")}
          </Button>
        {/if}
        <Button variant="ghost" size="icon-sm" aria-label={t("addons.uninstall", { name: a.name })} title={t("addons.uninstall", { name: a.name })} disabled={!!working} onclick={() => (confirmRemove = a.name)} class="text-muted-foreground max-md:size-11" data-testid="addons-uninstall">
          <Trash2 />
        </Button>
      </div>
    </div>
    {#if confirmRemove === a.name}
      <div class="flex flex-wrap items-center gap-2" data-testid="addons-remove-confirm">
        <span class="text-sm">{t("addons.confirmUninstall", { name: a.name })}</span>
        <Button variant="destructive" class="max-md:h-11" {@attach focusOnMount} onclick={() => void uninstall(a.name)} data-testid="addons-remove">
          {t("addons.remove")}
        </Button>
        <Button variant="secondary" class="max-md:h-11" onclick={() => (confirmRemove = undefined)}>
          {t("addons.cancel")}
        </Button>
      </div>
    {/if}
    {#if c}
      <div class="flex flex-col gap-1 rounded-md border p-2 text-xs" data-testid="addons-update-card">
        <p class="font-medium">{t("addons.updateTitle", { name: a.name, current: c.current.slice(0, 7), latest: c.latest.slice(0, 7) })}</p>
        {#if c.error}<p class="text-destructive">{t("addons.updateError", { error: c.error })}</p>{/if}
        {#each c.added as x (`+${x}`)}
          <p class="[overflow-wrap:anywhere]">+ {x}</p>
        {/each}
        {#each c.removed as x (`-${x}`)}
          <p class="[overflow-wrap:anywhere]">− {x}</p>
        {/each}
        <div>
          <Button size="sm" class="max-md:h-11" disabled={!!working || !!c.error} onclick={() => void update(c)} data-testid="addons-update">
            {t("addons.update")}
          </Button>
        </div>
      </div>
    {/if}
    {#if entries.length > 0}
      <details class="text-xs" data-testid="addons-log">
        <summary class="cursor-pointer text-muted-foreground">{t("addons.log", { count: entries.length })}</summary>
        <ul class="mt-1 flex flex-col gap-0.5">
          {#each entries as e, i (i)}
            <li class={cn("[overflow-wrap:anywhere] font-mono", e.level === "error" ? "text-destructive" : e.level === "warn" && "text-warning")} data-testid="addons-log-entry" data-level={e.level}>
              {new Date(e.at).toLocaleTimeString()} [{e.level}] {e.text}
            </li>
          {/each}
        </ul>
        <Button size="sm" variant="ghost" class="mt-1 max-md:h-11" onclick={() => onClearLog?.(a.name)} data-testid="addons-log-clear">
          {t("addons.logClear")}
        </Button>
      </details>
    {/if}
  </li>
{/snippet}

<ConfigDialog title={t("addons.title")} {open} {onClose} busy={installing} testId="addons-dialog">
  <section class="flex flex-col gap-2" aria-label={t("addons.installTitle")}>
    <div role="radiogroup" aria-label={t("addons.installTitle")} class="flex gap-1">
      {#each KINDS as k (k)}
        <button
          type="button"
          role="radio"
          aria-checked={kind === k}
          onclick={() => (kind = k)}
          class={cn("flex h-7 items-center rounded-md px-2.5 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11", kind === k && "bg-secondary text-foreground")}
          data-testid={`addons-source-${k}`}
        >
          {k === "git" ? t("addons.sourceGit") : t("addons.sourceLocal")}
        </button>
      {/each}
    </div>
    {#if kind === "git"}
      <div class="flex flex-wrap gap-2">
        <input type="text" bind:value={url} onkeydown={submitOnEnter} placeholder={t("addons.urlPlaceholder")} aria-label={t("addons.url")} autocomplete="off" spellcheck={false} class={cn(INPUT, "min-w-0 flex-[3_1_14rem]")} data-testid="addons-url" />
        <input type="text" bind:value={ref} onkeydown={submitOnEnter} placeholder={t("addons.refPlaceholder")} aria-label={t("addons.ref")} autocomplete="off" spellcheck={false} class={cn(INPUT, "min-w-0 flex-[1_1_9rem]")} data-testid="addons-ref" />
      </div>
    {:else}
      <input type="text" bind:value={path} onkeydown={submitOnEnter} placeholder={t("addons.pathPlaceholder")} aria-label={t("addons.path")} autocomplete="off" spellcheck={false} class={INPUT} data-testid="addons-path" />
    {/if}
    <div>
      <Button class="max-md:h-11" disabled={installing || !!working || !(kind === "git" ? url.trim() : path.trim())} onclick={() => void install()} data-testid="addons-install">
        {installing ? t("addons.installing") : t("addons.install")}
      </Button>
    </div>
  </section>
  {#if pick}
    <section class="flex flex-col gap-2 rounded-lg border p-3" data-testid="addons-pick" aria-label={t("addons.pickTitle")}>
      <h3 class="font-medium text-[14px]">{t("addons.pickTitle")}</h3>
      <ul class="flex flex-col gap-1">
        {#each pick.items as c (c.path)}
          <li data-testid="addons-candidate" data-path={c.path}>
            <label class={cn("flex items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-secondary/50 max-md:min-h-11", c.error && "opacity-70")}>
              <input
                type="checkbox"
                class="mt-1"
                disabled={!!c.error || installing}
                checked={checked.has(c.path)}
                onchange={(e) => (checked = e.currentTarget.checked ? new Set(checked).add(c.path) : new Set([...checked].filter((x) => x !== c.path)))}
                data-testid="addons-candidate-check"
              />
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="[overflow-wrap:anywhere]">
                  {c.name || c.path || t("addons.rootPath")}
                  {#if c.version}<span class="text-muted-foreground text-xs">{c.version}</span>{/if}
                </span>
                {#if c.description}<span class="text-muted-foreground text-xs leading-4">{c.description}</span>{/if}
                <span class="text-muted-foreground text-xs [overflow-wrap:anywhere]">{c.path || t("addons.rootPath")}</span>
                {#if c.error || failures[c.path]}<span class="text-destructive text-xs" data-testid="addons-candidate-error">{c.error ?? failures[c.path]}</span>{/if}
              </span>
            </label>
          </li>
        {/each}
      </ul>
      <div class="flex flex-wrap gap-2">
        <Button class="max-md:h-11" disabled={installing || checked.size === 0} onclick={() => void installSelected()} data-testid="addons-install-selected">
          {installing ? t("addons.installing") : t("addons.installSelected")}
        </Button>
        <Button variant="secondary" class="max-md:h-11" disabled={installing} onclick={() => (pick = undefined)}>
          {t("addons.cancel")}
        </Button>
      </div>
    </section>
  {/if}
  {#if error}<Banner kind="error">{error}</Banner>{/if}
  {#if notice}<Banner kind="success">{notice}</Banner>{/if}
  {#if freshAddon}{@render card(freshAddon)}{/if}
  {#if loading}
    <p class="text-muted-foreground text-sm">{t("addons.loading")}</p>
  {:else if loadError}
    <Banner kind="error">{t("addons.loadFailed", { error: loadError })}</Banner>
  {:else if rows.length === 0 && !freshAddon}
    <p class="text-muted-foreground text-sm">{t("addons.none")}</p>
  {:else if rows.length > 0}
    <section class="flex flex-col gap-px">
      <h3 class="my-1.5 px-3 text-[13px] text-muted-foreground leading-4">{t("addons.installed")}</h3>
      <ul class="flex flex-col gap-px">
        {#each rows as a (a.name)}{@render row(a)}{/each}
      </ul>
    </section>
  {/if}
  {#if Object.keys(conflicts).length > 0}
    <section class="flex flex-col gap-2" data-testid="addons-conflicts">
      <h3 class="px-3 text-[13px] text-muted-foreground leading-4">{t("addons.conflicts")}</h3>
      {#each Object.entries(conflicts) as [target, names] (target)}
        <label class="flex flex-wrap items-center gap-2 px-3 text-sm">
          <span class="[overflow-wrap:anywhere]">{t("addons.conflictFor", { target })}</span>
          <select
            value={names.includes(list.picks[target] ?? "") ? list.picks[target] : names[0]}
            onchange={(e) => void act("pick", { type: "addons.pickRenderer", target, name: e.currentTarget.value })}
            class="h-9 rounded-md bg-secondary/60 px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
            data-testid={`addons-pick-${target}`}
          >
            {#each names as n (n)}
              <option value={n}>{n}</option>
            {/each}
          </select>
        </label>
      {/each}
    </section>
  {/if}
</ConfigDialog>
