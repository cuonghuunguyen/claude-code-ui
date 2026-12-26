<script lang="ts">
  import { untrack } from "svelte";
  import { assistantProviderLabel, assistantProvidersOf, DEFAULT_COMMIT_INSTRUCTION, DEFAULT_ENGINE, EFFORTS, jiraIsCloud, LOCAL_SIDE, SESSION_MODES, type ClaudeAccountInfo, type Effort, type Engine, type Label, type ModelInfo, type ProjectOverrides, type Settings, type SettingsResult } from "@claude-ui/protocol";
  import type { Request } from "@web/client.ts";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { setLabels, withLabel } from "@web/labels.ts";
  import { baseName } from "@web/paths.ts";
  import { jiraOf, jiraOriginOf, jiraTokenFor, overridesOf, overridesRequest } from "@web/project-settings.ts";
  import { EFFORT_LABEL, MODE_KEYS } from "@web/toolbar-options.ts";
  import Switch from "@/components/app/switch.svelte";
  import Banner from "@/components/app/config-dialog-banner.svelte";
  import ConfigDialog from "@/components/app/config-dialog.svelte";
  import LabelIcon from "@/components/app/label-icon.svelte";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import InstructionSetting from "./instruction-setting.svelte";
  import LabelDialog from "./label-dialog.svelte";
  import ProjectJiraToken from "./project-jira-token.svelte";
  import Choice from "./project-settings-dialog-choice.svelte";
  import Row from "./project-settings-dialog-row.svelte";
  import Section from "./project-settings-dialog-section.svelte";
  import TextField from "./project-settings-dialog-text-field.svelte";
  import type { Change, Ui } from "./project-settings-dialog.types.ts";

  type Props = {
    open: boolean;
    /** The Project (never a Worktree path: a Worktree reads its Project's entry). */
    cwd: string;
    name: string;
    /** Side id of the Project, `local` for this daemon. */
    side: string;
    /** Engines this Project's machine offers. */
    engines: Engine[];
    /** Models of an Engine for this Project (the model catalogue). */
    modelsOf: (engine: Engine) => ModelInfo[];
    /** Asks for the model list of an Engine that is fetched on demand. */
    loadModels: (engine: Engine) => void;
    request: <T>(msg: Request) => Promise<T>;
    /** Bumped when another client changed the settings. */
    changed?: number;
    onClose: () => void;
  };
  let { open, cwd, name, side, engines, modelsOf, loadModels, request, changed = 0, onClose }: Props = $props();

  /** What `git.commitMessageModel` means when the daemon sends none (an older one). */
  const DEFAULT_COMMIT_MODEL = "haiku";
  const DEFAULT_ACCOUNT = "__default__";

  let settings = $state.raw<Settings>();
  let accounts = $state.raw<ClaudeAccountInfo[]>([]);
  let envToken = $state(false);
  let tokens = $state.raw<Pick<SettingsResult, "jiraToken" | "jiraTokens">>({});
  // The daemon takes one Project's entry (settings.project); an older one only the whole map.
  let projectPatch = $state<boolean>();
  let error = $state<string>();
  let fieldError = $state<{ id: string; message: string }>();
  let busy = $state(false);
  let labelOpen = $state(false);
  let labelButton = $state<HTMLButtonElement | null>(null);
  // The Label dialog never outlives its Project settings dialog or shows for another Project.
  $effect(() => {
    open;
    cwd;
    labelOpen = false;
  });

  const take = (r: SettingsResult) => {
    settings = r.settings;
    accounts = r.claudeAccounts ?? [];
    envToken = !!r.daemon?.claudeEnvToken;
    projectPatch = r.projectPatch;
    tokens = { jiraToken: r.jiraToken, jiraTokens: r.jiraTokens };
  };
  $effect(() => {
    if (!open) return;
    changed;
    let live = true;
    untrack(() =>
      request<SettingsResult>({ type: "settings.get" }).then(
        (r) => live && (take(r), (error = undefined)),
        (e: Error) => live && (error = e.message),
      ),
    );
    return () => void (live = false);
  });

  const all = $derived(settings?.projects?.overrides);
  const o: ProjectOverrides = $derived(overridesOf(all, side === LOCAL_SIDE ? {} : { [cwd]: side }, cwd));
  const globalEngine = $derived(settings?.sessions.engine ?? DEFAULT_ENGINE);
  const engine = $derived(o.engine ?? globalEngine);
  const hasSettings = $derived(!!settings);
  $effect(() => {
    const e = engine;
    if (open && hasSettings) untrack(() => loadModels(e));
  });

  // The Assistant's access keys (docs/spec.md "Assistant: access"): Claude, each OpenCode provider that has a model here, and any stored key that is no longer listed.
  const accessFull = $derived(o.assistantAccess === "full");
  $effect(() => {
    if (open && hasSettings && accessFull && engines.includes("opencode")) untrack(() => loadModels("opencode"));
  });
  const providerKeys = $derived.by(() => {
    const listed = engines.includes("opencode") ? modelsOf("opencode").flatMap((m) => (m.value.includes("/") ? [`opencode/${m.value.split("/")[0]}`] : [])) : [];
    return [...new Set(["claude", ...listed, ...assistantProvidersOf(o)])];
  });
  const saveProviders = (key: string, on: boolean) => {
    const next = providerKeys.filter((k) => (k === key ? on : assistantProvidersOf(o).includes(k)));
    if (!next.length) return ui.save("project-assistant-access", { assistantAccess: undefined, assistantProviders: undefined });
    return ui.save("project-assistant-providers", { assistantProviders: next.length === 1 && next[0] === "claude" ? undefined : next });
  };

  const save = async (id: string, change: Change): Promise<boolean> => {
    busy = true;
    try {
      take(await request<SettingsResult>(overridesRequest(all, side, cwd, change, projectPatch)));
      fieldError = undefined;
      return true;
    } catch (e) {
      fieldError = { id, message: (e as Error).message };
      return false;
    } finally {
      busy = false;
    }
  };

  // Label and commit message instruction keep their own cwd-keyed maps (labels.projects, git.commitMessageInstructions); a patch replaces the whole map.
  const projectLabel = $derived(settings?.labels && Object.hasOwn(settings.labels.projects, cwd) ? settings.labels.projects[cwd] : undefined);
  const saveLabel = async (label: Label | undefined) => {
    const r = await request<SettingsResult>({ type: "settings.set", patch: { labels: { projects: withLabel(settings!.labels.projects, cwd, label) } } });
    take(r);
    setLabels(r.settings.labels);
  };
  const saveInstruction = async (next: string) => {
    const { [cwd]: _, ...rest } = settings!.git.commitMessageInstructions;
    busy = true;
    try {
      take(await request<SettingsResult>({ type: "settings.set", patch: { git: { commitMessageInstructions: next ? { ...rest, [cwd]: next } : rest } } }));
      fieldError = undefined;
    } catch (e) {
      fieldError = { id: "project-commit-instruction", message: (e as Error).message };
    } finally {
      busy = false;
    }
  };

  const ui: Ui = {
    get busy() {
      return busy;
    },
    get error() {
      return fieldError;
    },
    save,
  };

  const modeOptions = $derived(SESSION_MODES.map((m) => ({ value: m, label: t(MODE_KEYS[m].label) })));
  const effortOptions = $derived(EFFORTS.filter((e) => e !== "default").map((e) => ({ value: e, label: t(EFFORT_LABEL[e]) })));
  const models = $derived(modelsOf(engine));
  const modelOptions = $derived([...models.map((m) => ({ value: m.value, label: m.displayName })), ...(o.model && !models.some((m) => m.value === o.model) ? [{ value: o.model, label: o.model }] : [])]);
  const accountName = (id: string) => (id === "cli" ? t("app.plan.accountCli") : id === "" ? t("app.plan.accountDefault") : (accounts.find((a) => a.id === id)?.name ?? id));
  const accountOptions = $derived([...(envToken ? [{ value: DEFAULT_ACCOUNT, label: t("app.plan.accountDefault") }] : []), { value: "cli", label: t("app.plan.accountCli") }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]);
  const modeNow = $derived(settings?.sessions.defaultMode);
  // Jira: the connection in effect, and who shares the token of its origin. Shown only when the daemon keeps a token per origin (`jiraTokens`).
  const jiraNow = $derived(settings?.jira ? jiraOf(all, side, cwd, settings.jira) : undefined);
  const jiraOrigin = $derived(jiraNow ? jiraOriginOf(jiraNow.url) : "");
  const sharedWith = $derived.by(() => {
    const others = Object.entries(all ?? {}).flatMap(([s, projects]) => Object.entries(projects).filter(([c, p]) => !(s === side && c === cwd) && p.jira?.url && jiraOriginOf(p.jira.url) === jiraOrigin));
    return [...(settings?.jira && jiraOriginOf(settings.jira.url) === jiraOrigin ? [t("projectSettings.jira.sharedGlobal")] : []), ...(others.length ? [t("projectSettings.jira.sharedProjects", { count: others.length })] : [])].join(", ");
  });
  // A model or effort belongs to an Engine: setting one pins the Engine the Project uses now, so a later change of the global Engine (the last one used) does not give it to another Engine.
  const pinEngine = (v: string | undefined): Change => (v !== undefined && o.engine === undefined ? { engine: globalEngine } : {});
</script>

<ConfigDialog title={t("projectSettings.title", { name })} {open} {onClose} testId="project-settings-dialog">
  {#if error}<Banner kind="error">{error}</Banner>{/if}
  {#if !settings && !error}<p class="text-muted-foreground text-sm">{t("settings.loading")}</p>{/if}
  {#if settings && !settings.projects}<p class="text-muted-foreground text-sm" data-testid="project-settings-unsupported">{t("projectSettings.unsupported")}</p>{/if}
  {#if settings?.projects}
    {@const s = settings}
    <p class="text-muted-foreground text-xs">{t("projectSettings.intro")}</p>
    {#if s.labels}
      <Section id="identity" title={t("projectSettings.group.identity")}>
        <div class="flex flex-col gap-1 border-t py-2" data-testid="project-label">
          <div class="flex gap-3 max-md:flex-col max-md:gap-1">
            <div class="min-w-0 flex-1">
              <span class="block text-sm">{t("projectSettings.label.label")}</span>
              <span class="block text-muted-foreground text-xs">{t("projectSettings.label.hint")}</span>
            </div>
            <div class="flex items-center gap-2 max-md:w-full">
              {#if projectLabel?.icon}<LabelIcon icon={projectLabel.icon} class="size-6 text-lg" />{/if}
              <span class="min-w-0 max-w-40 truncate text-sm max-md:max-w-none max-md:flex-1" data-testid="project-label-name">{projectLabel?.name || name}</span>
              <Button bind:ref={labelButton} variant="outline" type="button" onclick={() => (labelOpen = true)} class="max-md:h-11" data-testid="project-label-edit">{t("projectSettings.label.edit")}</Button>
            </div>
          </div>
        </div>
      </Section>
    {/if}
    <Section id="sessions" title={t("projectSettings.group.sessions")}>
      <Row {ui} id="project-engine" label={t("projectSettings.engine.label")} hint={t("projectSettings.engine.hint")} set={o.engine !== undefined} reset={{ engine: undefined, model: undefined, effort: undefined }}>
        {#snippet children(p)}
          <Choice
            {ui}
            id="project-engine"
            {p}
            value={o.engine}
            globalValue={ENGINE_NAME[globalEngine]}
            options={[...new Set([...engines, ...(o.engine ? [o.engine] : [])])].map((e) => ({ value: e, label: ENGINE_NAME[e] }))}
            onChange={(v) => ui.save("project-engine", { engine: v as Engine | undefined, model: undefined, effort: undefined })}
          />
        {/snippet}
      </Row>
      <Row {ui} id="project-model" label={t("projectSettings.model.label")} hint={t("projectSettings.model.hint")} set={o.model !== undefined} reset={{ model: undefined }}>
        {#snippet children(p)}
          <Choice {ui} id="project-model" {p} value={o.model} globalValue={t("projectSettings.default")} options={modelOptions} onChange={(v) => ui.save("project-model", { model: v, ...pinEngine(v) })} />
        {/snippet}
      </Row>
      <Row {ui} id="project-effort" label={t("projectSettings.effort.label")} hint={t("projectSettings.effort.hint")} set={o.effort !== undefined} reset={{ effort: undefined }}>
        {#snippet children(p)}
          <Choice {ui} id="project-effort" {p} value={o.effort} globalValue={t("projectSettings.default")} options={effortOptions} onChange={(v) => ui.save("project-effort", { effort: v as Effort | undefined, ...pinEngine(v) })} />
        {/snippet}
      </Row>
      <Row {ui} id="project-mode" label={t("projectSettings.mode.label")} hint={t("projectSettings.mode.hint")} set={o.mode !== undefined} reset={{ mode: undefined }}>
        {#snippet children(p)}
          <Choice {ui} id="project-mode" {p} value={o.mode} globalValue={modeNow ? t(MODE_KEYS[modeNow].label) : t("projectSettings.default")} options={modeOptions} onChange={(v) => ui.save("project-mode", { mode: v as ProjectOverrides["mode"] })} />
        {/snippet}
      </Row>
      {#if side === LOCAL_SIDE}
        <Row {ui} id="project-account" label={t("projectSettings.account.label")} hint={t("projectSettings.account.hint")} set={o.account !== undefined} reset={{ account: undefined }}>
          {#snippet children(p)}
            <Choice
              {ui}
              id="project-account"
              {p}
              value={o.account === undefined ? undefined : o.account === "" ? DEFAULT_ACCOUNT : o.account}
              globalValue={accountName(s.claude?.account ?? "")}
              options={accountOptions}
              onChange={(v) => ui.save("project-account", { account: v === undefined ? undefined : v === DEFAULT_ACCOUNT ? "" : v })}
            />
          {/snippet}
        </Row>
      {:else}
        <p class="border-t py-2 text-muted-foreground text-xs" data-testid="project-account-side">{t("projectSettings.account.side")}</p>
      {/if}
      <Row {ui} id="project-assistant-access" label={t("projectSettings.assistantAccess.label")} hint={t("projectSettings.assistantAccess.hint")} set={o.assistantAccess !== undefined || o.assistantProviders !== undefined} reset={{ assistantAccess: undefined, assistantProviders: undefined }}>
        {#snippet children(p)}
          <Switch
            on={o.assistantAccess === "full"}
            label={t("projectSettings.assistantAccess.label")}
            held={ui.busy}
            describedBy={p.describedBy}
            testId="project-assistant-access-switch"
            text={t(o.assistantAccess === "full" ? "projectSettings.assistantAccess.full" : "projectSettings.assistantAccess.none")}
            title={t(o.assistantAccess === "full" ? "projectSettings.assistantAccess.switchOff" : "projectSettings.assistantAccess.switchOn")}
            onToggle={(on) => ui.save("project-assistant-access", { assistantAccess: on ? "full" : undefined, ...(!on && { assistantProviders: undefined }) })}
          />
        {/snippet}
      </Row>
      {#if accessFull}
        <Row {ui} id="project-assistant-providers" label={t("projectSettings.assistantProviders.label")} hint={t("projectSettings.assistantProviders.hint")} set={o.assistantProviders !== undefined} reset={{ assistantProviders: undefined }}>
          {#snippet children(p)}
            <div class="flex flex-col gap-2" role="group" aria-describedby={p.describedBy}>
              {#each providerKeys as key (key)}
                {@const on = assistantProvidersOf(o).includes(key)}
                <Switch {on} label={assistantProviderLabel(key)} held={ui.busy} testId={`project-assistant-provider-${key.replace("/", "-")}`} text={assistantProviderLabel(key)} title={assistantProviderLabel(key)} onToggle={(v) => saveProviders(key, v)} />
              {/each}
            </div>
          {/snippet}
        </Row>
      {/if}
    </Section>
    <Section id="inline" title={t("projectSettings.group.inline")}>
      <Row {ui} id="project-inline-model" label={t("projectSettings.inlineModel.label")} hint={t("projectSettings.inlineModel.hint")} set={o.inlineTask?.model !== undefined} reset={{ inlineTask: { model: undefined } }}>
        {#snippet children(p)}
          <TextField {ui} id="project-inline-model" value={o.inlineTask?.model} globalValue={s.inlineTask?.model ?? ""} onSave={(v) => ui.save("project-inline-model", { inlineTask: { model: v } })} {p} />
        {/snippet}
      </Row>
      <Row {ui} id="project-inline-opencode" label={t("projectSettings.inlineOpenCode.label")} hint={t("projectSettings.inlineOpenCode.hint")} set={o.inlineTask?.openCodeModel !== undefined} reset={{ inlineTask: { openCodeModel: undefined } }}>
        {#snippet children(p)}
          <TextField {ui} id="project-inline-opencode" value={o.inlineTask?.openCodeModel} globalValue={s.inlineTask?.openCodeModel ?? ""} onSave={(v) => ui.save("project-inline-opencode", { inlineTask: { openCodeModel: v } })} {p} />
        {/snippet}
      </Row>
      {#if engines.includes("codex")}
        <Row {ui} id="project-inline-codex" label={t("projectSettings.inlineCodex.label")} hint={t("projectSettings.inlineCodex.hint")} set={o.inlineTask?.codexModel !== undefined} reset={{ inlineTask: { codexModel: undefined } }}>
          {#snippet children(p)}
            <TextField {ui} id="project-inline-codex" value={o.inlineTask?.codexModel} globalValue={s.inlineTask?.codexModel ?? ""} onSave={(v) => ui.save("project-inline-codex", { inlineTask: { codexModel: v } })} {p} />
          {/snippet}
        </Row>
      {/if}
    </Section>
    {#if s.git}
      {@const git = s.git}
      <Section id="commit" title={t("projectSettings.group.commit")}>
        <Row {ui} id="project-commit-engine" label={t("projectSettings.commitEngine.label")} hint={t("projectSettings.commitEngine.hint")} set={o.commitMessage?.engine !== undefined} reset={{ commitMessage: { engine: undefined } }} warning={(o.commitMessage?.engine ?? git.commitMessageEngine) === "codex" && !engines.includes("codex") ? t("settings.git.codexOff") : undefined}>
          {#snippet children(p)}
            <Choice
              {ui}
              id="project-commit-engine"
              {p}
              value={o.commitMessage?.engine}
              globalValue={ENGINE_NAME[git.commitMessageEngine ?? "claude"]}
              options={[...new Set([...engines, ...(o.commitMessage?.engine ? [o.commitMessage.engine] : [])])].map((e) => ({ value: e, label: ENGINE_NAME[e] }))}
              onChange={(v) => ui.save("project-commit-engine", { commitMessage: { engine: v as Engine | undefined } })}
            />
          {/snippet}
        </Row>
        <Row {ui} id="project-commit-model" label={t("projectSettings.commitModel.label")} hint={t("projectSettings.commitModel.hint")} set={o.commitMessage?.model !== undefined} reset={{ commitMessage: { model: undefined } }}>
          {#snippet children(p)}
            <TextField {ui} id="project-commit-model" value={o.commitMessage?.model} globalValue={git.commitMessageModel || DEFAULT_COMMIT_MODEL} onSave={(v) => ui.save("project-commit-model", { commitMessage: { model: v } })} {p} />
          {/snippet}
        </Row>
        <Row {ui} id="project-commit-opencode" label={t("projectSettings.commitOpenCode.label")} hint={t("projectSettings.commitOpenCode.hint")} set={o.commitMessage?.openCodeModel !== undefined} reset={{ commitMessage: { openCodeModel: undefined } }}>
          {#snippet children(p)}
            <TextField {ui} id="project-commit-opencode" value={o.commitMessage?.openCodeModel} globalValue={git.commitMessageOpenCodeModel ?? ""} onSave={(v) => ui.save("project-commit-opencode", { commitMessage: { openCodeModel: v } })} {p} />
          {/snippet}
        </Row>
        {#if engines.includes("codex")}
          <Row {ui} id="project-commit-codex" label={t("projectSettings.commitCodex.label")} hint={t("projectSettings.commitCodex.hint")} set={o.commitMessage?.codexModel !== undefined} reset={{ commitMessage: { codexModel: undefined } }}>
            {#snippet children(p)}
              <TextField {ui} id="project-commit-codex" value={o.commitMessage?.codexModel} globalValue={git.commitMessageCodexModel ?? ""} onSave={(v) => ui.save("project-commit-codex", { commitMessage: { codexModel: v } })} {p} />
            {/snippet}
          </Row>
        {/if}
        <InstructionSetting
          id="project-commit-instruction"
          label={t("projectSettings.commit.label")}
          hint={t("projectSettings.commit.hint")}
          value={git.commitMessageInstructions[cwd] ?? ""}
          placeholder={git.commitMessageInstruction || DEFAULT_COMMIT_INSTRUCTION}
          onSave={(next) => void saveInstruction(next)}
        />
        {#if fieldError?.id === "project-commit-instruction"}
          <p role="alert" class="text-destructive text-xs" data-testid="project-commit-instruction-error">{fieldError.message}</p>
        {/if}
      </Section>
    {/if}
    <Section id="history" title={t("projectSettings.group.history")}>
      <Row {ui} id="project-history" label={t("projectSettings.history.label")} hint={t("projectSettings.history.hint")} set={o.history?.enabled !== undefined} reset={{ history: { enabled: undefined } }}>
        {#snippet children(p)}
          <Choice
            {ui}
            id="project-history"
            {p}
            value={o.history?.enabled === undefined ? undefined : o.history.enabled ? "on" : "off"}
            globalValue={s.history?.enabled === false ? t("projectSettings.off") : t("projectSettings.on")}
            options={[
              { value: "on", label: t("projectSettings.on") },
              { value: "off", label: t("projectSettings.off") },
            ]}
            onChange={(v) => ui.save("project-history", { history: { enabled: v === undefined ? undefined : v === "on" } })}
          />
        {/snippet}
      </Row>
    </Section>
    {#if tokens.jiraTokens && s.jira && jiraNow}
      {@const jira = s.jira}
      {@const now = jiraNow}
      <Section id="jira" title={t("projectSettings.group.jira")}>
        <Row {ui} id="project-jira-url" label={t("jira.url")} hint={t("projectSettings.jira.url.hint")} set={o.jira?.url !== undefined} reset={{ jira: { url: undefined } }}>
          {#snippet children(p)}
            <TextField {ui} id="project-jira-url" value={o.jira?.url} globalValue={jira.url} onSave={(v) => ui.save("project-jira-url", { jira: { url: v } })} {p} />
          {/snippet}
        </Row>
        {#if jiraIsCloud(now.url) || o.jira?.email !== undefined}
          <Row {ui} id="project-jira-email" label={t("jira.email")} hint={t("jira.emailHint")} set={o.jira?.email !== undefined} reset={{ jira: { email: undefined } }}>
            {#snippet children(p)}
              <TextField {ui} id="project-jira-email" value={o.jira?.email} globalValue={jira.email} onSave={(v) => ui.save("project-jira-email", { jira: { email: v } })} {p} />
            {/snippet}
          </Row>
        {/if}
        {#key `${side}|${cwd}|${jiraOrigin}`}
          <ProjectJiraToken project={{ side, cwd }} url={now.url} own={o.jira?.url !== undefined} cloud={jiraIsCloud(now.url)} tokenSet={jiraTokenFor(tokens, now.url)} {sharedWith} {request} onResult={take} />
        {/key}
        <Row {ui} id="project-jira-jql" label={t("jira.jql")} hint={t("projectSettings.jira.jql.hint")} set={o.jira?.jql !== undefined} reset={{ jira: { jql: undefined } }}>
          {#snippet children(p)}
            <TextField {ui} id="project-jira-jql" value={o.jira?.jql} globalValue={jira.jql} onSave={(v) => ui.save("project-jira-jql", { jira: { jql: v } })} {p} />
          {/snippet}
        </Row>
        <Row {ui} id="project-jira-template" label={t("jira.template")} hint={t("jira.templateHint")} set={o.jira?.template !== undefined} reset={{ jira: { template: undefined } }}>
          {#snippet children(p)}
            <TextField {ui} id="project-jira-template" value={o.jira?.template} globalValue={jira.template} onSave={(v) => ui.save("project-jira-template", { jira: { template: v } })} {p} />
          {/snippet}
        </Row>
      </Section>
    {/if}
  {/if}
  {#if settings?.labels}
    <LabelDialog open={labelOpen} title={t("label.projectTitle", { name })} fallbackName={baseName(cwd)} label={projectLabel} onSave={saveLabel} finalFocus={() => labelButton} onClose={() => (labelOpen = false)} />
  {/if}
</ConfigDialog>
