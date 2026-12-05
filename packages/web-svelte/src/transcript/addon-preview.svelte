<script lang="ts">
  // The addon preview page, hash route `#/addon-preview` (docs/spec.md "Addon preview"): every part of the app (packages/protocol/src/addon-parts.ts)
  // in every state, drawn by the real components over sample data (addon-preview-data.ts), no daemon session. An addon author picks a theme and a
  // mode here and, with Dev mode on, watches a CSS edit change the page.
  //
  // Stand-ins: a part whose component cannot run without a daemon, or is an inline element of App, is a static element with the same `data-part`
  // and attributes (and a `data-preview-standin` marker). Few on purpose: the shells (titlebar, sidebar, work-area, side-panel, session-area; the
  // session-area attributes come from the real `phaseOf` / `justFinished`) and the daemon-backed panels (graph, terminal, changes, commit message).
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import GitBranch from "@lucide/svelte/icons/git-branch";
  import Terminal from "@lucide/svelte/icons/terminal";
  import { untrack } from "svelte";
  import type { connect } from "@web/client.ts";
  import { enabledAddons } from "@web/addons.ts";
  import { CONTEXT, SAMPLE, FILES, idle, failed, LIST, PLAN_WINDOWS, PROJECT, permission, question, running, waiting, tools, TABS } from "@web/addon-preview-data.ts";
  import { emptySaved } from "@web/editor-persist.ts";
  import { createEditorStore } from "@web/editor-store.ts";
  import type { Key } from "@web/i18n.ts";
  import type { TabInfo } from "@web/tab-status.ts";
  import { applyTheme, loadPref, setColorTheme, type ThemePref } from "@web/theme.ts";
  import { addonThemes, THEMES, type ThemeId } from "@web/themes.ts";
  import Backdrop from "@/components/app/backdrop.svelte";
  import Toast from "@/components/app/toast.svelte";
  import ToastRegion from "@/components/app/toast-region.svelte";
  import { Button } from "@/components/ui/button";
  import { AddonsContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { colorTheme, dark as darkRune } from "@/lib/runes/theme.svelte";
  import PlanWindowRow from "../composer/plan-meter-plan-window-row.svelte";
  import ContextBar from "../composer/context-meter-context-bar.svelte";
  import TabsBar from "../chrome/tabs-bar.svelte";
  import SessionList from "../chrome/sidebar.svelte";
  import FilesPanel from "../files/files-panel.svelte";
  import Finishing from "./addon-preview-finishing.svelte";
  import Focus from "./addon-preview-focus.svelte";
  import Pane from "./addon-preview-pane.svelte";
  import Palette from "./addon-preview-palette.svelte";
  import Sample from "./addon-preview-sample.svelte";
  import Section from "./addon-preview-section.svelte";

  let { onBack }: { onBack: () => void } = $props();

  type Client = ReturnType<typeof connect>;
  const noop = () => {};
  /** A draft in the prompt box: the send button is the stop button while a turn runs with an empty box. */
  const DRAFT = "Also update the tests";
  /** What the real panels ask a daemon for: the sample project's files, nothing else. */
  const sampleClient = { request: async (m: { type: string }) => (m.type === "fs.list" ? { entries: FILES } : {}), onFsChanged: () => noop } as unknown as Client;

  const MODES: { pref: ThemePref; label: Key }[] = [
    { pref: "light", label: "addonPreview.light" },
    { pref: "dark", label: "addonPreview.dark" },
    { pref: "system", label: "addonPreview.system" },
  ];

  /** A static stand-in of a part that needs a daemon (see the file comment). */
  const STANDIN = "rounded-lg border bg-card p-3 text-sm";
  const card = "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-raised";
  const choose = "h-8 rounded-md border bg-background px-2 text-sm max-md:h-11";

  const addons = AddonsContext.get();
  const themeId = colorTheme();
  const dark = darkRune();
  let pref = $state<ThemePref>(loadPref());
  let stop: () => void = noop;
  $effect(() => () => stop());
  const pick = (p: ThemePref) => (stop(), (pref = p), (stop = applyTheme(p)));
  const list = $derived([...THEMES, ...addonThemes(enabledAddons(addons.current.addons))]);
  const id = $derived(list.some((x) => x.id === themeId.current) ? themeId.current : "default");
  let run = $state(0);
  let palette = $state(false);
  let toast = $state(true);
  // Its own empty storage: the page never reads or writes the editor tabs the user has open.
  const editors = untrack(() => createEditorStore(() => sampleClient, { load: emptySaved, write: noop }));

  const tabInfo = (tabId: string): TabInfo => {
    const x = TABS.find((x) => x.id === tabId) ?? TABS[0]!;
    return { title: x.title, cwd: PROJECT, state: x.state, unread: x.unread, group: "" };
  };
</script>

<div class="h-dvh overflow-y-auto bg-background text-foreground" data-testid="addon-preview" data-dark={dark.current ? "" : undefined}>
  <Backdrop />
  <main class="mx-auto flex max-w-7xl min-w-0 flex-col gap-8 px-4 py-4">
    <header class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" class="max-md:h-11" onclick={onBack} data-testid="addon-preview-back">
          <ArrowLeft />
          {t("addonPreview.back")}
        </Button>
        <h1 class="font-semibold text-xl">{t("addonPreview.title")}</h1>
      </div>
      <p class="max-w-3xl text-muted-foreground text-sm">{t("addonPreview.intro")}</p>
      <div class="flex flex-wrap items-end gap-4">
        <div role="group" aria-labelledby="preview-mode-label" class="flex flex-col gap-1">
          <span id="preview-mode-label" class="text-muted-foreground text-xs">
            {t("addonPreview.mode")}
          </span>
          <div class="flex gap-1">
            {#each MODES as m (m.pref)}
              <Button variant={pref === m.pref ? "default" : "outline"} size="sm" class="max-md:h-11" aria-pressed={pref === m.pref} onclick={() => pick(m.pref)} data-testid={`addon-preview-mode-${m.pref}`}>
                {t(m.label)}
              </Button>
            {/each}
          </div>
        </div>
        <label class="flex flex-col gap-1">
          <span class="text-muted-foreground text-xs">{t("addonPreview.theme")}</span>
          <select class={choose} value={id} onchange={(e) => setColorTheme(e.currentTarget.value as ThemeId)} data-testid="addon-preview-theme">
            {#each list as x (x.id)}
              <option value={x.id}>{x.name}</option>
            {/each}
          </select>
        </label>
        <Button variant="outline" size="sm" class="max-md:h-11" onclick={() => (run += 1)} data-testid="addon-preview-replay">
          {t("addonPreview.replay")}
        </Button>
      </div>
    </header>

    <Section id="session" name="addonPreview.session" field="addonPreview.sessionHint" workArea>
      <Sample name="addonPreview.running" state="data-phase=thinking · send data-state=running">
        <Pane id="preview-running" view={running()} state="running" insert={DRAFT} />
      </Sample>
      <Sample name="addonPreview.permission" state="data-phase=waiting · permission-panel">
        <Pane id="preview-permission" view={permission()} state="needs_input" insert={DRAFT} />
      </Sample>
      <Sample name="addonPreview.waiting" state="send data-state=needs_input">
        <Pane id="preview-waiting" view={waiting()} state="needs_input" insert={DRAFT} />
      </Sample>
      <Sample name="addonPreview.question" state="data-phase=waiting · question-panel">
        <Pane id="preview-question" view={question()} state="needs_input" />
      </Sample>
      <Sample name="addonPreview.finished" state="data-phase=idle · data-just-finished (1200 ms)">
        {#key run}<Finishing {run} />{/key}
      </Sample>
      <Sample name="addonPreview.idle" state="data-phase=idle · send data-state=idle">
        <Pane id="preview-idle" view={idle()} state="idle" />
      </Sample>
      <Sample name="addonPreview.error" state="data-phase=idle · send data-state=disconnected">
        <Pane id="preview-error" view={failed()} state="error" connected={false} />
      </Sample>
      <Sample name="addonPreview.tools" state="data-status=pending|running|done|error|denied|stopped" wide>
        <Pane id="preview-tools" view={tools()} state="idle" />
      </Sample>
    </Section>

    <Section id="frame" name="addonPreview.frame" field="addonPreview.frameHint">
      <Sample name="addonPreview.titlebar">
        <header class="flex h-9 items-center gap-2 rounded-lg border px-3 text-sm max-md:h-11" data-testid="titlebar" data-part="titlebar" data-preview-standin="">
          <span class="min-w-0 flex-1 truncate font-medium">{t("addonPreview.titlebarText")}</span>
        </header>
      </Sample>
      <Sample name="addonPreview.tabs" state="data-state=new|running|needs_input|unread|idle · data-active">
        <div class="min-w-0 overflow-hidden rounded-lg border bg-background">
          <TabsBar tabs={TABS.map((x) => x.id)} activeId={SAMPLE.tab} info={tabInfo} onSelect={noop} onClose={noop} onMove={noop} onMoveGroup={noop} onMoveGroupTo={noop} onNew={noop} onAction={noop} onRenamed={noop} focus={{ count: 2 }} />
        </div>
      </Sample>
      <Sample name="addonPreview.sidebar" state="data-state=running|needs_input|idle|error|closed">
        <aside class="flex h-[28rem] min-w-0 flex-col overflow-hidden rounded-2xl border p-2" data-testid="sidebar" data-part="sidebar" data-preview-standin="">
          <SessionList list={LIST} projects={[PROJECT]} state={(s) => s.state} unread={new Set(["s-idle"])} activeId={SAMPLE.session} onOpen={noop} onNew={noop} onRemove={noop} onOpenProject={noop} onAction={noop} onRenamed={noop} />
        </aside>
      </Sample>
      <Sample name="addonPreview.focus" state="data-focus-opened (1200 ms)">
        <Focus {run} />
      </Sample>
    </Section>

    <Section id="panels" name="addonPreview.panels" field="addonPreview.standinHint">
      <Sample name="addonPreview.files">
        <section class={`${card} h-[26rem]`} data-testid="side-panel" data-part="side-panel" data-preview-standin="" aria-label={t("addonPreview.files")}>
          <FilesPanel client={sampleClient} status={SAMPLE.status} cwd={PROJECT} onSend={noop} showTree onToggleTree={noop} {editors} />
        </section>
      </Sample>
      <Sample name="addonPreview.graph">
        <div class={`${STANDIN} flex h-40 flex-col gap-2`} data-testid="graph-panel" data-part="graph-panel" data-preview-standin="">
          <span class="flex items-center gap-1.5 text-muted-foreground text-xs">
            <GitBranch class="size-3.5" aria-hidden="true" />
            {SAMPLE.branch}
          </span>
          <span class="truncate">a1b2c3d {t("addonPreview.commitA")}</span>
          <span class="truncate text-muted-foreground">e4f5a6b {t("addonPreview.commitB")}</span>
        </div>
      </Sample>
      <Sample name="addonPreview.changes">
        <div class={`${STANDIN} flex flex-col gap-2`}>
          <button type="button" class="flex min-h-8 items-center gap-2 rounded-md px-2 text-left hover:bg-accent max-md:min-h-11" data-testid="changed-file" data-part="changed-file" data-preview-standin="">
            <span class="text-warning text-xs">M</span>
            <span class="min-w-0 flex-1 truncate">{SAMPLE.file}</span>
          </button>
          <pre class="overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs" data-testid="file-diff" data-part="file-diff" data-preview-standin="">{SAMPLE.diff}</pre>
          <textarea rows="2" aria-label={t("addonPreview.commitMessage")} value={t("addonPreview.commitMessageText")} class="resize-none rounded-md border bg-background p-2 text-sm" data-testid="commit-message" data-part="commit-message" data-preview-standin=""></textarea>
        </div>
      </Sample>
      <Sample name="addonPreview.terminal">
        <div class="flex h-40 flex-col overflow-hidden rounded-lg border bg-card" data-testid="terminal" data-part="terminal" data-preview-standin="">
          <div class="flex h-9 items-center gap-1 border-b px-2 text-sm">
            <button type="button" role="tab" aria-selected="true" class="flex h-7 items-center gap-1 rounded-md bg-secondary px-2 max-md:h-11" data-testid="terminal-tab" data-part="terminal-tab" data-preview-standin="">
              <Terminal class="size-3.5" aria-hidden="true" />
              {SAMPLE.shell}
            </button>
          </div>
          <pre class="flex-1 overflow-hidden p-2 font-mono text-xs">{SAMPLE.output}</pre>
        </div>
      </Sample>
    </Section>

    <Section id="overlays" name="addonPreview.overlays" field="addonPreview.overlaysHint">
      <Sample name="addonPreview.plan" state="data-level=ok|warning|limit">
        <ul class="flex flex-col gap-3 rounded-2xl border bg-popover p-3 text-popover-foreground">
          {#each PLAN_WINDOWS as w (w.kind)}
            <PlanWindowRow {w} now={Date.now()} />
          {/each}
        </ul>
      </Sample>
      <Sample name="addonPreview.context">
        <div class="rounded-2xl border bg-popover p-3 text-popover-foreground text-sm">
          <p class="text-muted-foreground text-xs">{`${CONTEXT.totalTokens} / ${CONTEXT.maxTokens} · ${CONTEXT.percentage}%`}</p>
          <ContextBar usage={CONTEXT} />
        </div>
      </Sample>
      <Sample name="addonPreview.toast">
        <!-- A transform makes this box the containing block of the region, which is fixed in the app: the region stays in the box. -->
        <div class="relative h-32 overflow-hidden rounded-2xl border [transform:translateZ(0)]">
          <ToastRegion>
            {#if toast}<Toast message={t("addonPreview.toastText")} action={{ label: t("addonPreview.toastAction"), onClick: noop }} onClose={() => (toast = false)} />{/if}
          </ToastRegion>
          {#if !toast}
            <Button variant="outline" size="sm" class="m-3 max-md:h-11" onclick={() => (toast = true)}>
              {t("addonPreview.toastShow")}
            </Button>
          {/if}
        </div>
      </Sample>
      <Sample name="addonPreview.palette">
        <div>
          <Button variant="outline" class="max-md:h-11" onclick={() => (palette = true)} data-testid="addon-preview-palette">
            {t("addonPreview.paletteOpen")}
          </Button>
          {#if palette}<Palette onClose={() => (palette = false)} />{/if}
        </div>
      </Sample>
    </Section>
  </main>
</div>
