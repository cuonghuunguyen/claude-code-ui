// Settings dialog (docs/spec.md "Settings"): two panes on the ConfigDialog shell, a list of groups under category headings on the left
// and the sections of the selected group on the right (below md: the list first, a group drills in with a Back button). App-wide,
// daemon-side settings come from SECTIONS (a section may hold rows of several settings sections); per-browser choices (General, Layout)
// never reach the daemon. Eleven groups under four headings (GH-1078); rarely changed rows sit in a collapsed Advanced block.
// A later setting is one more row in SECTIONS or a section component; a later section joins a group in `groups`.
import { useContext, useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { APP_ICON_MAX, APP_ICON_PX, APP_NAME_DEFAULT, DEFAULT_COMMIT_INSTRUCTION, LOCAL_SIDE, optionType, type ClaudeAccountInfo, type DockerState, type Engine, type ProjectOverrides, type Settings, type SettingsPatch, type SettingsResult, type SideInfo, type UpdateCheckResult } from "@claude-ui/protocol";
import { sideStatus, sideTitle } from "./sides.tsx";
import { LabelDialog } from "./label-dialog.tsx";
import { LabelIcon } from "./label-icon.tsx";
import { saveLabel } from "./labels.ts";
import { useLabels } from "./labels-react.ts";
import { saveApp } from "./app-icon.ts";
import { useAppIcon, useAppName } from "./app-icon-react.ts";
import type { Request } from "./client.ts";
import { Banner, ConfigDialog } from "./config-dialog.tsx";
import { isImeKey } from "./ime.ts";
import { Switch } from "./switch.tsx";
import { saveKeepAwake, wakeLockReason, wakeLockSupported } from "./keep-awake.ts";
import { useKeepAwakeSetting } from "./keep-awake-react.ts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DIFF_MODES, saveDiffMode, type DiffMode } from "./diff-mode.ts";
import { useDefaultDiffMode } from "./diff-mode-react.ts";
import { loadSidebarView, saveSidebarView, VIEW_EVENT } from "./sessions.ts";
import { AUTO_CLOSE, type AutoClose } from "./tab-cleanup.ts";
import { TAB_GROUPINGS, type TabGrouping } from "./tab-grouping.ts";
import { USAGE_RINGS, saveUsageRing, type UsageRing } from "./usage-ring.ts";
import { useUsageRing } from "./usage-ring-react.ts";
import { GuideSection } from "./guide-settings.tsx";
import { AboutSection } from "./about-settings.tsx";
import { BrowserLogsSection } from "./browser-logs-settings.tsx";
import type { UpdateInfo } from "./update.tsx";
import { PerformanceSection } from "./perf-settings.tsx";
import { SEND_MODES, saveSendMode, type SendMode } from "./send-mode.ts";
import { useSendMode } from "./send-mode-react.ts";
import { saveSignalOnly } from "./signal.ts";
import { useSignalOnly } from "./signal-react.ts";
import { saveShakeLocate } from "./locate.ts";
import { useShakeLocate } from "./locate-react.ts";
import { usePhone } from "@/lib/use-narrow.ts";
import { cn } from "@/lib/utils";
import { IN_APP_EVENT, loadInApp, saveInApp } from "./notify.ts";
import { useKeymap } from "./keymap-react.ts";
import { keyText } from "./shortcuts.ts";
import { KeyTipsRow } from "./key-tip.tsx";
import { setRecommendationsOn } from "./recommendations.ts";
import { useRecommendationsOn } from "./recommendations-react.ts";
import { ChevronLeftIcon, FolderCogIcon, PencilIcon } from "lucide-react";
import { InstructionSetting } from "./instruction-setting.tsx";
import { ListSetting } from "./list-setting.tsx";
import { AdvancedBlock } from "./settings-advanced.tsx";
import { ClaudeAccountSection } from "./claude-account-settings.tsx";
import { JiraSection } from "./jira-settings.tsx";
import { overridesOf } from "./project-settings.ts";
import { OpenCodeSection } from "./opencode-settings.tsx";
import { OpenAppSection } from "./open-app-settings.tsx";
import { onDaemonMachine } from "./open-external-menu.ts";
import { getThemeOptions, setColorTheme, setThemeOption, type OptionState } from "./theme.ts";
import { useColorTheme, useDark } from "./theme-react.ts";
import { LOCALES, setLocalePref, t, type Key } from "./i18n.ts";
import { useLocale, useT } from "./i18n-react.ts";
import { addonThemes, swatchOf, THEMES, type Theme, type ThemeId } from "./themes.ts";
import { enabledAddons } from "./addons.ts";
import { AddonsContext } from "./addons-react.ts";

import { loadGroup, saveGroup, storeGroup, takeLandOnGroup } from "./settings-group.ts";
export { saveGroup };

type Category = "App" | "Sessions" | "Integrations" | "System";
type Group = { id: string; title: string; category: Category; body: ReactNode };

/** One titled block of rows inside a group's panel. */
function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`settings-${id}`} className="flex flex-col" data-testid={`settings-${id}`}>
      <h3 id={`settings-${id}`} className="pb-1 font-medium text-[13px] text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}


/** The titlebar usage ring's window (per browser); a row of Sessions › Usage. */
function UsageRingRow() {
  const t = useT();
  const ring = useUsageRing();
  return (
    <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11" data-testid="settings-usage-ring-row">
      <div className="min-w-0 flex-1">
        <span id="settings-usage-ring-label" className="block text-sm">{t("settings.usageRing.label")}</span>
        <span id="settings-usage-ring-hint" className="block text-muted-foreground text-xs">{t("settings.usageRing.hint")}</span>
      </div>
      <Select value={ring} onValueChange={(v) => v && saveUsageRing(v as UsageRing)}>
        <SelectTrigger aria-labelledby="settings-usage-ring-label" aria-describedby="settings-usage-ring-hint" data-testid="settings-usage-ring" className="w-40 max-md:data-[size=default]:h-11">
          <SelectValue>{(v: UsageRing) => USAGE_RINGS.find((r) => r.value === v)?.label ?? v}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {USAGE_RINGS.map((r) => (
            <SelectItem key={r.value} value={r.value} data-testid={`settings-usage-ring-${r.value}`}>
              {r.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The Signal only row (GH-205): one browser-wide preference, also toggled by the palette command and its shortcut. */
function TimelineSection() {
  const t = useT();
  const on = useSignalOnly();
  const keys = keyText(useKeymap()("signal.toggle"));
  return (
    <Section id="timeline" title={t("settings.timeline.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-timeline-signal-label" className="block text-sm">
            {t("settings.timeline.signal")} {keys && <kbd className="ml-1 rounded border px-1 font-mono text-[10px] text-muted-foreground" data-testid="settings-signal-keys">{keys}</kbd>}
          </span>
          <span id="settings-timeline-signal-hint" className="block text-muted-foreground text-xs">
            {t("settings.timeline.hint")}
          </span>
        </div>
        <Switch on={on} label={t("settings.timeline.signal")} held={false} onToggle={saveSignalOnly} title={on ? t("settings.timeline.showAll") : t("settings.timeline.fold")} describedBy="settings-timeline-signal-hint" testId="settings-signal-only" />
      </div>
    </Section>
  );
}

/** While Claude works, what Enter does: steer the turn or queue the message (per browser). */
function SendingSection() {
  const t = useT();
  const mode = useSendMode();
  return (
    <Section id="sending" title={t("settings.sending.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-send-mode-label" className="block text-sm">{t("settings.sending.label")}</span>
          <span id="settings-send-mode-hint" className="block text-muted-foreground text-xs">{t("settings.sending.hint")}</span>
        </div>
        <Select value={mode} onValueChange={(v) => v && saveSendMode(v as SendMode)}>
          <SelectTrigger aria-labelledby="settings-send-mode-label" aria-describedby="settings-send-mode-hint" data-testid="settings-send-mode" className="w-44 max-md:data-[size=default]:h-11">
            <SelectValue>{(v: SendMode) => SEND_MODES.find((m) => m.value === v)?.label ?? v}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {SEND_MODES.map((m) => (
              <SelectItem key={m.value} value={m.value} data-testid={`settings-send-mode-${m.value}`}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Section>
  );
}

/** Light half = the theme's light card, dark half = its dark card. */
function Swatch({ id, list }: { id: ThemeId; list: readonly Theme[] }) {
  const [l, d] = swatchOf(id, list);
  return (
    <span className="inline-flex h-4 w-7 shrink-0 overflow-hidden rounded-[4px] ring-1 ring-border" aria-hidden data-testid="settings-theme-swatch">
      <span className="flex-1" style={{ background: l }} />
      <span className="flex-1" style={{ background: d }} />
    </span>
  );
}

/** UI language: System (the browser's) or a shipped catalog, each under its own name; kept per browser. */
function LanguageRow() {
  const t = useT();
  const { pref } = useLocale();
  const label = (v: string) => (v === "system" ? t("language.system") : (LOCALES[v]?.name ?? v));
  return (
    <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
      <div className="min-w-0 flex-1">
        <span id="settings-language-label" className="block text-sm">{t("language.label")}</span>
        <span id="settings-language-hint" className="block text-muted-foreground text-xs">{t("language.hint")}</span>
      </div>
      <Select value={pref} onValueChange={(v) => v && setLocalePref(v)}>
        <SelectTrigger aria-labelledby="settings-language-label" aria-describedby="settings-language-hint" data-testid="settings-language" className="w-44 max-md:data-[size=default]:h-11">
          <SelectValue>{label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {["system", ...Object.keys(LOCALES)].map((v) => (
            <SelectItem key={v} value={v} data-testid={`settings-language-${v}`} lang={v === "system" ? undefined : v}>
              {label(v)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The app icon (daemon setting, every browser; docs/spec.md "Settings" › App icon): the browser tab at once, an installed app via its manifest. */
function AppIconRow({ request }: { request: <T>(msg: Request) => Promise<T> }) {
  const t = useT();
  const icon = useAppIcon();
  const name = useAppName();
  // The default name is no custom name: the dialog shows it as the placeholder.
  const custom = name === APP_NAME_DEFAULT ? "" : name;
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11" data-testid="settings-app-icon">
      {icon ? <LabelIcon icon={icon} className="size-8 text-2xl" /> : <img alt="" src="/icon.svg" className="size-8 shrink-0 rounded-sm" />}
      <div className="min-w-0 flex-1">
        <span id="settings-app-icon-label" className="block text-sm">{t("settings.appIcon.label")}</span>
        <span className="block truncate font-medium text-sm" data-testid="settings-app-name">{name}</span>
        <span id="settings-app-icon-hint" className="block text-muted-foreground text-xs">{t("settings.appIcon.hint")}</span>
      </div>
      <button type="button" onClick={() => setEditing(true)} aria-describedby="settings-app-icon-hint" className="h-8 shrink-0 rounded-md border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-app-icon-change">
        {t("settings.appIcon.change")}
      </button>
      <LabelDialog
        open={editing}
        iconPx={APP_ICON_PX}
        iconMax={APP_ICON_MAX}
        title={t("settings.appIcon.label")}
        fallbackName={APP_NAME_DEFAULT}
        label={icon || custom ? { ...(custom && { name: custom }), ...(icon && { icon }) } : undefined}
        onSave={(l) => saveApp(request, { icon: l?.icon ?? "", name: l?.name?.trim() ?? "" })}
        onClose={() => setEditing(false)}
      />
    </div>
  );
}

/** One control of a theme option, by type: switch (boolean), select, slider with its value (range) or colour input. The label is the manifest's; every control is a native or labelled element, so it is keyboard accessible; 44 px tall below md. */
function OptionRow({ o, onSet }: { o: OptionState; onSet: (v: boolean | string | number) => void }) {
  const { option, value } = o;
  const type = optionType(option);
  const tid = `settings-theme-option-${o.id}`;
  const row = "flex items-center gap-3 border-t py-2 max-md:min-h-11";
  if (type === "boolean") {
    return (
      <div className={row}>
        <span className="min-w-0 flex-1 text-sm">{o.label}</span>
        <Switch on={value === true} label={o.label} held={false} onToggle={onSet} title={o.label} testId={tid} />
      </div>
    );
  }
  return (
    <div className={row}>
      <span id={`${tid}-label`} className="min-w-0 flex-1 text-sm">{o.label}</span>
      {option.type === "select" && (
        <Select value={String(value)} onValueChange={(v) => v && onSet(v)}>
          <SelectTrigger aria-labelledby={`${tid}-label`} data-testid={tid} className="w-44 max-md:data-[size=default]:h-11">
            <SelectValue>{(v: string) => option.choices.find((c) => c.value === v)?.label ?? v}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {option.choices.map((c) => (
              <SelectItem key={c.value} value={c.value} data-testid={`${tid}-${c.value}`}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {option.type === "range" && (
        <>
          <input
            type="range"
            aria-labelledby={`${tid}-label`}
            min={option.min}
            max={option.max}
            step={option.step}
            value={Number(value)}
            onChange={(e) => onSet(e.currentTarget.valueAsNumber)}
            data-testid={tid}
            className="h-5 w-32 cursor-pointer accent-primary max-md:h-11"
          />
          <output aria-hidden="true" className="w-10 text-right text-muted-foreground text-xs tabular-nums" data-testid={`${tid}-value`}>
            {String(value)}
          </output>
        </>
      )}
      {option.type === "color" && (
        <input
          type="color"
          aria-labelledby={`${tid}-label`}
          value={String(value)}
          onChange={(e) => onSet(e.currentTarget.value)}
          data-testid={tid}
          className="h-8 w-10 cursor-pointer rounded-md border bg-transparent p-0.5 max-md:h-11 max-md:w-11"
        />
      )}
    </div>
  );
}

/** The colour theme (per browser; the titlebar button still cycles light / dark / system inside it). */
function AppearanceSection({ app, request }: { app?: Settings["app"]; request: <T>(msg: Request) => Promise<T> }) {
  const t = useT();
  const stored = useColorTheme();
  const dark = useDark();
  // Built-in themes, then those of the enabled addons. A stored addon theme whose addon is off shows Default (its look is the default tokens).
  const addons = useContext(AddonsContext).addons;
  const list = useMemo(() => [...THEMES, ...addonThemes(enabledAddons(addons))], [addons]);
  const id = list.some((th) => th.id === stored) ? stored : "default";
  const [optionsRev, bump] = useReducer((n: number) => n + 1, 0);
  const options = useMemo(() => getThemeOptions(list.find((th) => th.id === id)), [list, id, optionsRev]);
  return (
    <section aria-labelledby="settings-appearance-title" className="flex flex-col" data-testid="settings-appearance">
      <h3 id="settings-appearance-title" className="pb-1 font-medium text-[13px] text-muted-foreground">
        {t("settings.appearance.title")}
      </h3>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-theme-label" className="block text-sm">{t("settings.theme.label")}</span>
          <span id="settings-theme-hint" className="block text-muted-foreground text-xs">{t("settings.theme.hint")}</span>
        </div>
        <Select value={id} onValueChange={(v) => v && setColorTheme(v as ThemeId)}>
          <SelectTrigger aria-labelledby="settings-theme-label" aria-describedby="settings-theme-hint" data-testid="settings-theme" className="w-44 max-md:data-[size=default]:h-11">
            <SelectValue>
              {(v: ThemeId) => (
                <>
                  <Swatch id={v} list={list} />
                  {list.find((th) => th.id === v)?.name ?? v}
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {list.map((th) => (
              <SelectItem key={th.id} value={th.id} data-testid={`settings-theme-${th.id}`}>
                <Swatch id={th.id} list={list} />
                {th.name}
                {!th.light && th.dark && <span className="text-muted-foreground text-xs">{t("settings.theme.darkOnly")}</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {options.map((o) => (
        <OptionRow key={o.id} o={o} onSet={(v) => (setThemeOption(id, o.id, v), bump())} />
      ))}
      <LanguageRow />
      {app && <AppIconRow request={request} />}
      {id === "dracula" && !dark && (
        <div data-testid="settings-theme-dracula-warning" className="flex flex-col pb-2">
          <Banner kind="warning">{t("settings.theme.draculaWarning")}</Banner>
        </div>
      )}
    </section>
  );
}

/** The Sides group (GH-458): per WSL distro and container, "Start with Claude UI" and "Update automatically" (daemon side.prefs); every machine incl. this one has a custom name and icon (GH-515). */
function SidesSection({ sides, request, onError }: { sides: SideInfo[]; request: <T>(msg: Request) => Promise<T>; onError: (m: string) => void }) {
  const t = useT();
  const names = useLabels().sides;
  const [editing, setEditing] = useState<SideInfo>();
  const rows = sides.filter((x) => x.id !== LOCAL_SIDE);
  const set = (side: string, patch: { start?: boolean; update?: boolean }) => void request({ type: "side.prefs", side, ...patch }).catch((e: Error) => onError(e.message));
  return (
    <section aria-labelledby="settings-sides" className="flex flex-col" data-testid="settings-sides">
      <h3 id="settings-sides" className="pb-1 font-medium text-[13px] text-muted-foreground">
        {t("settings.sides.title")}
      </h3>
      {!!rows.length && (
        <div aria-hidden className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-3 border-t pt-2 pb-1 text-center text-muted-foreground text-xs">
          <span />
          <span>{t("settings.sides.colStart")}</span>
          <span>{t("settings.sides.colUpdate")}</span>
        </div>
      )}
      {sides.map((r) => {
        const local = r.id === LOCAL_SIDE;
        const title = sideTitle(r, names);
        const status = local ? "" : r.state === "ready" ? (r.updatePending ? t("side.updatePending") : t("settings.sides.running")) : (sideStatus(r)?.text ?? "");
        const dot = r.state === "ready" ? "bg-success" : r.state === "starting" || r.state === "reconnecting" ? "animate-pulse bg-warning motion-reduce:animate-none" : r.state === "error" ? "bg-destructive" : "bg-muted-foreground/40";
        const sub = title !== r.label ? [r.label, status].filter(Boolean).join(" · ") : status;
        return (
          <div key={r.id} className={cn("grid items-center gap-3 border-t py-2 max-md:min-h-11", local && !rows.length ? "grid-cols-1" : "grid-cols-[1fr_5.5rem_5.5rem]")} data-testid={`settings-side-${r.id}`}>
            <div className="flex min-w-0 items-start gap-2">
              {local ? <span aria-hidden className="mt-1.5 size-2 shrink-0" /> : <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", dot)} />}
              {names[r.id]?.icon && <LabelIcon icon={names[r.id]!.icon!} className="mt-0.5 size-4 text-[13px]" />}
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm" title={title} data-testid="settings-side-name">{title}</span>
                {sub && <span className={cn("block break-words text-xs", r.state === "error" ? "text-destructive" : "text-muted-foreground")}>{sub}</span>}
                {!local && r.state !== "ready" && sideStatus(r)?.action === "retry" && (
                  <button type="button" onClick={() => void request({ type: "side.start", side: r.id }).catch((e: Error) => onError(e.message))} className="mt-1 h-6 rounded-md border px-2 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid={`settings-side-retry-${r.id}`}>
                    {t("side.retry")}
                  </button>
                )}
                {!local && sideStatus(r)?.action === "updateRemote" && (
                  <button type="button" onClick={() => void request({ type: "side.updateRemote", side: r.id }).catch((e: Error) => onError(e.message))} className="mt-1 h-6 rounded-md border px-2 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid={`settings-side-update-remote-${r.id}`}>
                    {t("side.update")}
                  </button>
                )}
              </div>
              <button type="button" aria-label={t("settings.sides.edit", { name: title })} title={t("sidebar.menu.rename")} onClick={() => setEditing(r)} className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:size-11" data-testid={`settings-side-edit-${r.id}`}>
                <PencilIcon className="size-3.5" />
              </button>
            </div>
            {!local && (
              <>
                <div className="flex justify-center">
                  <Switch on={!!r.autoStart} label={t("settings.sides.startLabel", { name: title })} held={false} onToggle={(on) => set(r.id, { start: on })} title={t("settings.sides.start")} testId={`settings-side-start-${r.id}`} />
                </div>
                <div className="flex justify-center">
                  <Switch on={r.autoUpdate !== false} label={t("settings.sides.updateLabel", { name: title })} held={!r.autoStart} onToggle={(on) => set(r.id, { update: on })} title={r.autoStart ? t("settings.sides.update") : t("settings.sides.needsStart")} testId={`settings-side-update-${r.id}`} />
                </div>
              </>
            )}
          </div>
        );
      })}
      {!rows.length && <p className="border-t py-2 text-muted-foreground text-sm">{t("settings.sides.empty")}</p>}
      <p className="pt-1 text-muted-foreground text-xs">{t("settings.sides.hint")}</p>
      <LabelDialog
        open={!!editing}
        title={t("label.machineTitle", { name: editing ? sideTitle(editing, names) : "" })}
        fallbackName={editing?.label ?? ""}
        label={editing && Object.hasOwn(names, editing.id) ? names[editing.id] : undefined}
        onSave={(l) => saveLabel(request, "sides", editing!.id, l)}
        onClose={() => setEditing(undefined)}
      />
    </section>
  );
}

/** GH-518: the master switch of recommendations (per browser). */
function RecommendationsSection() {
  const t = useT();
  const on = useRecommendationsOn();
  return (
    <Section id="recs" title={t("settings.rec.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span className="block text-sm">{t("settings.rec.label")}</span>
          <span id="settings-rec-hint" className="block text-muted-foreground text-xs">
            {t("settings.rec.hint")}
          </span>
        </div>
        <Switch on={on} label={t("settings.rec.label")} held={false} onToggle={setRecommendationsOn} title={t("settings.rec.label")} describedBy="settings-rec-hint" testId="settings-recommendations" />
      </div>
    </Section>
  );
}

/** The Keep screen awake rows (GH-361): this browser only; the titlebar button and the palette command change the same setting. */
function ScreenSection({ settings, daemon, saving, save }: { settings?: Settings; daemon?: SettingsResult["daemon"]; saving: boolean; save: (patch: SettingsPatch) => Promise<void> }) {
  const t = useT();
  const ka = daemon?.keepAwake;
  // GH-523: Keep screen awake also sets Keep computer awake, when this daemon can.
  const linked = !!settings?.power && !!ka?.supported;
  const s = useKeepAwakeSetting();
  const supported = wakeLockSupported();
  return (
    <Section id="screen" title={t("settings.screen.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span className="block text-sm">{t("settings.screen.awake")}</span>
          <span id="settings-awake-hint" className="block text-muted-foreground text-xs">
            {supported
              ? t("settings.screen.awakeHint")
              : t("settings.screen.unavailable", { reason: wakeLockReason() })}
          </span>
        </div>
        <Switch on={s.on} label={t("settings.screen.awake")} held={!supported} onToggle={(on) => (saveKeepAwake({ ...s, on }), linked && void save({ power: { keepAwake: on } }))} title={t("settings.screen.awake")} describedBy="settings-awake-hint" testId="settings-keep-awake" />
      </div>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span className="block text-sm">{t("settings.screen.onlyRunning")}</span>
          <span id="settings-awake-running-hint" className="block text-muted-foreground text-xs">
            {t("settings.screen.onlyRunningHint")}
          </span>
        </div>
        <Switch on={s.onlyRunning} label={t("settings.screen.onlyRunning")} held={!s.on || !supported} onToggle={(onlyRunning) => saveKeepAwake({ ...s, onlyRunning })} title={t("settings.screen.onlyRunning")} describedBy="settings-awake-running-hint" testId="settings-keep-awake-running" />
      </div>
      {settings?.power && (
        <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
          <div className="min-w-0 flex-1">
            <span className="block text-sm">{t("settings.screen.computer")}</span>
            <span id="settings-computer-awake-hint" className="block text-muted-foreground text-xs">
              {ka && !ka.supported ? t("settings.screen.computerUnsupported") : t("settings.screen.computerHint")}
            </span>
            {ka?.error && settings.power.keepAwake && (
              <span id="settings-computer-awake-error" className="block text-destructive text-xs" data-testid="settings-computer-awake-error">
                {t("settings.screen.computerError", { error: ka.error })}
              </span>
            )}
          </div>
          <Switch on={settings.power.keepAwake} label={t("settings.screen.computer")} held={saving || ka?.supported === false} onToggle={(on) => void save({ power: { keepAwake: on } })} title={t("settings.screen.computer")} describedBy="settings-computer-awake-hint settings-computer-awake-error" testId="settings-computer-awake" />
        </div>
      )}
    </Section>
  );
}

/** In-app (per browser; the page hears it through IN_APP_EVENT), Push (this browser's subscription) and Desktop (daemon-side) rows. */
function NotificationsSection({ push, settings, daemon, saving, save }: { push?: PushUi; settings?: Settings; daemon?: SettingsResult["daemon"]; saving: boolean; save: (patch: SettingsPatch) => Promise<void> }) {
  const t = useT();
  const [inApp, setInApp] = useState(loadInApp);
  useEffect(() => {
    const sync = (e: Event) => setInApp((e as CustomEvent<boolean>).detail ?? loadInApp());
    window.addEventListener(IN_APP_EVENT, sync);
    return () => window.removeEventListener(IN_APP_EVENT, sync);
  }, []);
  return (
    <section aria-labelledby="settings-notifications-title" className="flex flex-col" data-testid="settings-notifications">
      <h3 id="settings-notifications-title" className="pb-1 font-medium text-[13px] text-muted-foreground">
        {t("settings.notifications.title")}
      </h3>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span className="block text-sm">{t("settings.inApp.label")}</span>
          <span id="settings-in-app-hint" className="block text-muted-foreground text-xs">
            {t("settings.inApp.hint")}
          </span>
        </div>
        <Switch on={inApp} label={t("settings.inApp.label")} held={false} onToggle={(on) => (setInApp(on), saveInApp(on))} title={t("settings.inApp.label")} describedBy="settings-in-app-hint" testId="settings-in-app" />
      </div>
      {push && (
        <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
          <div className="min-w-0 flex-1">
            <span className="block text-sm">{t("settings.push.label")}</span>
            <span id="settings-push-hint" className="block text-muted-foreground text-xs">
              {push.supported
                ? t("settings.push.hint")
                : t("settings.push.unsupported")}
            </span>
            {push.error && (
              <span role="alert" className="mt-1 block text-destructive text-xs">
                {push.error}
              </span>
            )}
          </div>
          <Switch on={push.on} label={t("settings.push.label")} held={!push.supported || push.busy} onToggle={push.toggle} title={t("settings.push.label")} describedBy="settings-push-hint" testId="settings-push" />
        </div>
      )}
      {/* An older daemon sends no `notifications`: no row. */}
      {settings?.notifications && (
        <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
          <div className="min-w-0 flex-1">
            <span className="block text-sm">{daemon?.host ? t("settings.desktop.labelHost", { host: daemon.host }) : t("settings.desktop.label")}</span>
            <span id="settings-notifications-desktop-hint" className="block text-muted-foreground text-xs">
              {daemon?.desktopForcedOff
                ? t("settings.desktop.forcedOff")
                : t("settings.desktop.hint")}
            </span>
          </div>
          <Switch
            on={settings.notifications.desktop && !daemon?.desktopForcedOff}
            label={t("settings.desktop.short")}
            held={saving || !!daemon?.desktopForcedOff}
            onToggle={(on) => void save({ notifications: { desktop: on } })}
            title={t("settings.desktop.short")}
            describedBy="settings-notifications-desktop-hint"
            testId="settings-notifications-desktop"
          />
        </div>
      )}
    </section>
  );
}

/** The sidebar's own per-browser view (its options menu writes the same object). */
function SidebarSection() {
  const t = useT();
  const [view, setView] = useState(loadSidebarView);
  useEffect(() => {
    const sync = () => setView(loadSidebarView());
    window.addEventListener(VIEW_EVENT, sync);
    return () => window.removeEventListener(VIEW_EVENT, sync);
  }, []);
  return (
    <Section id="sidebar" title={t("settings.sidebar.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-sidebar-needs-attention-label" className="block text-sm">{t("settings.sidebar.needsAttention")}</span>
          <span id="settings-sidebar-needs-attention-hint" className="block text-muted-foreground text-xs">{t("settings.sidebar.needsAttentionHint")}</span>
        </div>
        <Switch on={view.needsAttention} label={t("settings.sidebar.needsAttention")} held={false} onToggle={(on) => saveSidebarView({ ...loadSidebarView(), needsAttention: on })} title={t("settings.sidebar.needsAttention")} describedBy="settings-sidebar-needs-attention-hint" testId="settings-sidebar-needs-attention" />
      </div>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-sidebar-merge-label" className="block text-sm">{t("settings.sidebar.merge")}</span>
          <span id="settings-sidebar-merge-hint" className="block text-muted-foreground text-xs">{t("settings.sidebar.mergeHint")}</span>
        </div>
        <Switch on={view.merge} label={t("settings.sidebar.merge")} held={false} onToggle={(merge) => saveSidebarView({ ...loadSidebarView(), merge })} title={t("settings.sidebar.merge")} describedBy="settings-sidebar-merge-hint" testId="settings-sidebar-merge" />
      </div>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-sidebar-layout-label" className="block text-sm">{t("settings.sidebar.groupBy")}</span>
          <span id="settings-sidebar-layout-hint" className="block text-muted-foreground text-xs">{t("settings.sidebar.groupByHint")}</span>
        </div>
        <Select value={view.layout} onValueChange={(v) => v && saveSidebarView({ ...loadSidebarView(), layout: v as "default" | "classic" })}>
          <SelectTrigger aria-labelledby="settings-sidebar-layout-label" aria-describedby="settings-sidebar-layout-hint" data-testid="settings-sidebar-layout" className="w-40 max-md:data-[size=default]:h-11">
            <SelectValue>{(v: string) => (v === "classic" ? t("settings.sidebar.project") : t("settings.sidebar.worktree"))}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default" data-testid="settings-sidebar-layout-default">{t("settings.sidebar.worktree")}</SelectItem>
            <SelectItem value="classic" data-testid="settings-sidebar-layout-classic">{t("settings.sidebar.project")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Section>
  );
}

/** Tab bar choices; App owns them (per browser) and passes the values in. */
function TabsSection({ grouping, onGrouping, compact, onCompact, autoClose, onAutoClose }: { grouping: TabGrouping; onGrouping: (g: TabGrouping) => void; compact: boolean; onCompact?: (on: boolean) => void; autoClose: AutoClose; onAutoClose?: (v: AutoClose) => void }) {
  const t = useT();
  const phone = usePhone();
  const shake = useShakeLocate();
  return (
    <Section id="tabs" title={t("settings.tabs.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-tabs-grouping-label" className="block text-sm">{t("settings.tabs.grouping")}</span>
          <span id="settings-tabs-grouping-hint" className="block text-muted-foreground text-xs">{t("settings.tabs.groupingHint")}</span>
        </div>
        <Select value={grouping} onValueChange={(v) => v && onGrouping(v as TabGrouping)}>
          <SelectTrigger aria-labelledby="settings-tabs-grouping-label" aria-describedby="settings-tabs-grouping-hint" data-testid="settings-tabs-grouping" className="w-36 max-md:data-[size=default]:h-11">
            <SelectValue>{(v: TabGrouping) => TAB_GROUPINGS.find((g) => g.value === v)?.label ?? v}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {TAB_GROUPINGS.map((g) => (
              <SelectItem key={g.value} value={g.value} data-testid={`settings-tabs-grouping-${g.value}`}>
                {g.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {onCompact && (
        <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
          <div className="min-w-0 flex-1">
            <span id="settings-tabs-compact-label" className="block text-sm">{t("settings.tabs.compact")}</span>
            <span id="settings-tabs-compact-hint" className="block text-muted-foreground text-xs">
              {grouping === "none" ? t("settings.tabs.compactNeedsGrouping") : t("settings.tabs.compactHint")}
            </span>
          </div>
          <Switch on={compact && grouping !== "none"} label={t("settings.tabs.compact")} held={grouping === "none"} onToggle={onCompact} title={t("settings.tabs.compact")} describedBy="settings-tabs-compact-hint" testId="settings-tabs-compact" />
        </div>
      )}
      {onAutoClose && (
        <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
          <div className="min-w-0 flex-1">
            <span id="settings-tabs-autoclose-label" className="block text-sm">{t("settings.tabs.autoClose")}</span>
            <span id="settings-tabs-autoclose-hint" className="block text-muted-foreground text-xs">
              {t("settings.tabs.autoCloseHint")}
            </span>
          </div>
          <Select value={autoClose} onValueChange={(v) => v && onAutoClose(v as AutoClose)}>
            <SelectTrigger aria-labelledby="settings-tabs-autoclose-label" aria-describedby="settings-tabs-autoclose-hint" data-testid="settings-tabs-autoclose" className="w-36 max-md:data-[size=default]:h-11">
              <SelectValue>{(v: AutoClose) => AUTO_CLOSE.find((a) => a.value === v)?.label ?? v}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {AUTO_CLOSE.map((a) => (
                <SelectItem key={a.value} value={a.value} data-testid={`settings-tabs-autoclose-${a.value}`}>
                  {a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {!phone && (
        <AdvancedBlock id="tabs" count={1}>
          <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
            <div className="min-w-0 flex-1">
              <span id="settings-tabs-shake-label" className="block text-sm">{t("settings.tabs.shake")}</span>
              <span id="settings-tabs-shake-hint" className="block text-muted-foreground text-xs">{t("settings.tabs.shakeHint")}</span>
            </div>
            <Switch on={shake} label={t("settings.tabs.shake")} held={false} onToggle={saveShakeLocate} title={t("settings.tabs.shake")} describedBy="settings-tabs-shake-hint" testId="settings-tabs-shake" />
          </div>
        </AdvancedBlock>
      )}
    </Section>
  );
}

/** The mode a session's Changes panel opens in (per browser). */
function ChangesSection() {
  const t = useT();
  const diffMode = useDefaultDiffMode();
  return (
    <Section id="changes" title={t("settings.changes.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-changes-mode-label" className="block text-sm">{t("settings.changes.mode")}</span>
          <span id="settings-changes-mode-hint" className="block text-muted-foreground text-xs">{t("settings.changes.modeHint")}</span>
        </div>
        <Select value={diffMode} onValueChange={(v) => v && saveDiffMode(v as DiffMode)}>
          <SelectTrigger aria-labelledby="settings-changes-mode-label" aria-describedby="settings-changes-mode-hint" data-testid="settings-diff-mode" className="w-40 max-md:data-[size=default]:h-11">
            <SelectValue>{(v: DiffMode) => DIFF_MODES.find((m) => m.value === v)?.label ?? v}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {DIFF_MODES.map((m) => (
              <SelectItem key={m.value} value={m.value} data-testid={`settings-diff-mode-${m.value}`}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Section>
  );
}

/** Opens the Keyboard shortcuts dialog; the shortcut tips switch below it. */
function KeyboardSection({ onShortcuts }: { onShortcuts: () => void }) {
  const t = useT();
  return (
    <Section id="keyboard" title={t("settings.keyboard.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-keyboard-label" className="block text-sm">{t("settings.keyboard.shortcuts")}</span>
          <span id="settings-keyboard-hint" className="block text-muted-foreground text-xs">{t("settings.keyboard.hint")}</span>
        </div>
        <button type="button" onClick={onShortcuts} aria-describedby="settings-keyboard-hint" className="h-8 rounded-md border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-shortcuts">
          {t("settings.keyboard.customize")}
        </button>
      </div>
      <KeyTipsRow />
    </Section>
  );
}

/** A way to the Addons dialog from Settings (it installs, approves and updates; Settings only links to it). */
function AddonsSection({ onAddons }: { onAddons: () => void }) {
  const t = useT();
  return (
    <Section id="addons" title={t("settings.addons.title")}>
      <div className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <span id="settings-addons-label" className="block text-sm">{t("settings.addons.label")}</span>
          <span id="settings-addons-hint" className="block text-muted-foreground text-xs">{t("settings.addons.hint")}</span>
        </div>
        <button type="button" onClick={onAddons} aria-describedby="settings-addons-hint" className="h-8 rounded-md border px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-manage-addons">
          {t("settings.addons.manage")}
        </button>
      </div>
    </Section>
  );
}

/** The Launcher shortcut switch (GH-553): creates or removes the OS entry on the Hub's machine; the state comes from settings.get. */
function LauncherShortcutRow({ installed, request, onInstalled, onError }: { installed: boolean; request: <T>(msg: Request) => Promise<T>; onInstalled: (on: boolean) => void; onError: (m: string) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const toggle = (on: boolean) => {
    setBusy(true);
    request<{ installed: boolean }>({ type: "launcher.shortcut", on })
      .then((r) => (onInstalled(r.installed), onError("")), (e: Error) => onError(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex shrink-0 items-center gap-3 border-t py-2 max-md:min-h-11">
      <div className="min-w-0 flex-1">
        <span className="block text-sm">{t("settings.launcher.shortcut.label")}</span>
        <span id="settings-launcher-shortcut-hint" className="block text-muted-foreground text-xs">{t("settings.launcher.shortcut.hint")}</span>
      </div>
      <Switch on={installed} label={t("settings.launcher.shortcut.label")} held={busy} onToggle={toggle} title={t("settings.launcher.shortcut.label")} describedBy="settings-launcher-shortcut-hint" testId="settings-launcher-shortcut" />
    </div>
  );
}

type Row = { sec: keyof Settings; key: string } & ({ kind: "switch" } | { kind: "number"; min: number; max: number } | { kind: "list" } | { kind: "text" } | { kind: "line"; placeholder?: string } | { kind: "select"; options: { value: string; label?: Key }[]; parse?: (v: string) => unknown });
/** One titled block of daemon rows; `advanced` rows go in the collapsed Advanced block at its end. */
type DaemonSection = { id: string; title: Key; intro?: Key; rows: Row[]; advanced?: Row[] };
/** The select option's text: its catalog key, or the value itself for a setting value of VS Code's Git extension (true, subFolders, openEditors). */
const optionLabel = (o?: { value: string; label?: Key }) => o && (o.label ? t(o.label) : o.value);
const SESSION_MODE_OPTIONS: { value: string; label: Key }[] = [
  { value: "default", label: "settings.workerMode.default" },
  { value: "acceptEdits", label: "settings.workerMode.acceptEdits" },
  { value: "plan", label: "settings.workerMode.plan" },
  { value: "auto", label: "settings.workerMode.auto" },
];
const SECTIONS = {
  sessions: { id: "sessions", title: "settings.section.sessions", rows: [{ sec: "sessions", key: "defaultMode", kind: "select", options: SESSION_MODE_OPTIONS }] },
  features: {
    id: "features",
    title: "settings.section.features",
    rows: [
      { sec: "chat", key: "visualize", kind: "switch" },
      { sec: "focus", key: "nextForYou", kind: "switch" },
      { sec: "fork", key: "enabled", kind: "switch" },
      { sec: "terminalAccess", key: "enabled", kind: "switch" },
      { sec: "inlineTask", key: "enabled", kind: "switch" },
      { sec: "inlineTask", key: "model", kind: "line" },
      { sec: "inlineTask", key: "openCodeModel", kind: "line" },
    ],
  },
  usage: { id: "usageLimit", title: "settings.section.usageLimit", rows: [{ sec: "usageLimit", key: "autoContinue", kind: "switch" }] },
  orchestration: {
    id: "orchestration",
    title: "settings.section.orchestration",
    rows: [
      { sec: "orchestration", key: "enabled", kind: "switch" },
      { sec: "orchestration", key: "workerCap", kind: "number", min: 1, max: 20 },
      { sec: "orchestration", key: "closeFinished", kind: "switch" },
      { sec: "orchestration", key: "workerMode", kind: "select", options: [{ value: "coordinator", label: "settings.workerMode.coordinator" }, ...SESSION_MODE_OPTIONS] },
      { sec: "orchestration", key: "workerNotifications", kind: "switch" },
    ],
  },
  launcher: {
    id: "launcher",
    title: "settings.section.launcher",
    intro: "settings.launcher.intro",
    rows: [
      { sec: "launcher", key: "port", kind: "number", min: 1, max: 65535 },
      { sec: "launcher", key: "roots", kind: "list" },
      { sec: "launcher", key: "open", kind: "switch" },
      { sec: "launcher", key: "tailscale", kind: "switch" },
      { sec: "launcher", key: "lan", kind: "switch" },
      { sec: "launcher", key: "allowBypass", kind: "switch" },
      { sec: "launcher", key: "updateCheck", kind: "switch" },
      { sec: "launcher", key: "osNotify", kind: "switch" },
    ],
  },
  chrome: { id: "chrome", title: "settings.section.chrome", rows: [{ sec: "chrome", key: "enabled", kind: "switch" }] },
  repositories: {
    id: "git",
    title: "settings.section.git",
    intro: "settings.git.intro",
    rows: [{ sec: "git", key: "autoRepositoryDetection", kind: "select", options: ["true", "false", "subFolders", "openEditors"].map((value) => ({ value })), parse: (v) => (v === "true" ? true : v === "false" ? false : v) }],
    advanced: [
      { sec: "git", key: "repositoryScanIgnoredFolders", kind: "list" },
      { sec: "git", key: "scanRepositories", kind: "list" },
      { sec: "git", key: "ignoredRepositories", kind: "list" },
      { sec: "git", key: "detectSubmodules", kind: "switch" },
      { sec: "git", key: "ignoreSubmodules", kind: "switch" },
    ],
  },
  commitMessage: {
    id: "commitMessage",
    title: "settings.section.commitMessage",
    rows: [
      { sec: "git", key: "commitMessageEngine", kind: "select", options: [{ value: "claude", label: "settings.git.engine.claude" }, { value: "opencode", label: "settings.git.engine.opencode" }] },
      { sec: "git", key: "commitMessageModel", kind: "line", placeholder: "haiku" },
      { sec: "git", key: "commitMessageOpenCodeModel", kind: "line", placeholder: "provider/model" },
      { sec: "git", key: "commitMessageInstruction", kind: "text" },
      { sec: "git", key: "commitMessageWarm", kind: "switch" },
    ],
  },
  history: {
    id: "history",
    title: "settings.section.history",
    rows: [
      { sec: "history", key: "enabled", kind: "switch" },
      { sec: "history", key: "exclude", kind: "list" },
    ],
  },
  performance: { id: "performance", title: "settings.section.performance", rows: [{ sec: "performance", key: "monitor", kind: "switch" }] },
} satisfies Record<string, DaemonSection>;

/** This browser's Web Push switch (App owns the subscription: it needs the daemon connection). */
export type PushUi = { on: boolean; supported: boolean; busy: boolean; error?: string; toggle: () => void };

/** `changed`: bumped when another client changed the settings (reloads them). */
/** "Overridden in this project" with a button to the Project settings dialog: text and icon, so the state never rests on colour. `what`: the overridden fields when the marker covers a group. */
function OverriddenMarker({ id, what, onOpen }: { id: string; what?: string; onOpen?: () => void }) {
  const t = useT();
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs" data-testid={id}>
      <span id={`${id}-text`} className="inline-flex items-center gap-1 font-medium text-foreground">
        <FolderCogIcon className="size-3.5" aria-hidden />
        {what ? t("settings.overridden.fields", { fields: what }) : t("settings.overridden")}
      </span>
      {onOpen && (
        <button type="button" onClick={onOpen} className="flex h-6 items-center rounded-md px-1 underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 text-muted-foreground" data-testid={`${id}-open`}>
          {t("settings.overridden.open")}
        </button>
      )}
    </span>
  );
}

/** The global rows (`section.key`) the Project overrides; a string is overridden when it is not empty, as the daemon reads it. */
function overriddenRows(o: ProjectOverrides): Set<string> {
  const rows = new Set<string>();
  if (o.mode !== undefined) rows.add("sessions.defaultMode");
  if (o.inlineTask?.model) rows.add("inlineTask.model");
  if (o.inlineTask?.openCodeModel) rows.add("inlineTask.openCodeModel");
  if (o.history?.enabled !== undefined) rows.add("history.enabled");
  if (o.commitMessage?.engine) rows.add("git.commitMessageEngine");
  if (o.commitMessage?.model) rows.add("git.commitMessageModel");
  if (o.commitMessage?.openCodeModel) rows.add("git.commitMessageOpenCodeModel");
  return rows;
}

export function SettingsDialog({ open, changed = 0, request, onClose, tabGrouping, onTabGrouping, tabCompact = false, onTabCompact, tabAutoClose = "off", onTabAutoClose, onShortcuts, onAddons, onProvidersChanged, onLogin, onRestartGuide, onProjectSettings, push, sides, docker, update, onCheckUpdate, project }: { /** Opens the Project settings dialog of `project` (the Settings dialog closes). */ onProjectSettings?: () => void; /** Opens the Claude login terminal (none: no project is open). */ onLogin?: () => void; /** The project shown: its own commit message instruction gets a row in Settings › Files & Git. */ project?: { cwd: string; name: string; /** Side id of the Project; absent = `local`. */ side?: string }; update?: UpdateInfo; onCheckUpdate?: () => Promise<UpdateCheckResult>; sides?: SideInfo[]; docker?: DockerState; tabAutoClose?: AutoClose; onTabAutoClose?: (v: AutoClose) => void; push?: PushUi; open: boolean; changed?: number; request: <T>(msg: Request) => Promise<T>; onClose: () => void; tabGrouping?: TabGrouping; onTabGrouping?: (g: TabGrouping) => void; tabCompact?: boolean; onTabCompact?: (on: boolean) => void; onShortcuts?: () => void; onAddons?: () => void; /** An Engine's login or logout happened: its model lists are stale. */ onProvidersChanged?: (engine: Engine) => void; onRestartGuide?: () => void }) {
  const t = useT();
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState<string>();
  const [daemon, setDaemon] = useState<SettingsResult["daemon"]>();
  const [saving, setSaving] = useState(false);
  const [claudeAccounts, setClaudeAccounts] = useState<ClaudeAccountInfo[]>([]);
  const [jiraToken, setJiraToken] = useState(false);
  const [jiraTokenReset, setJiraTokenReset] = useState(false);
  // The number field's text while typing; committed on Enter or blur.
  const [draft, setDraft] = useState<Record<string, string>>({});
  const ask = useRef(request);
  ask.current = request;
  // What the shown Project overrides (a Worktree is passed as its Project; the Side keys the entry). None without a Project.
  const side = project?.side ?? LOCAL_SIDE;
  const overrides = project ? overridesOf(settings?.projects?.overrides, { [project.cwd]: side }, project.cwd) : {};
  const overriddenIn = overriddenRows(overrides);
  const openProject = project ? onProjectSettings : undefined;

  useEffect(() => {
    // A refetch (the own save's settings_changed included) keeps the drafts: a field still being edited is not overwritten.
    if (!open) return void setDraft({});
    let live = true;
    ask.current<SettingsResult>({ type: "settings.get" }).then(
      (r) => live && (setSettings(r.settings), setDaemon(r.daemon), setJiraToken(!!r.jiraToken), setJiraTokenReset(!!r.jiraTokenReset), setClaudeAccounts(r.claudeAccounts ?? []), setError(undefined)),
      (e: Error) => live && setError(e.message),
    );
    return () => void (live = false);
  }, [open, changed]);

  const save = async (patch: SettingsPatch, field?: string, rethrow = false, quiet = false) => {
    setSaving(true);
    try {
      const r = await ask.current<SettingsResult>({ type: "settings.set", patch });
      setSettings(r.settings);
      setDaemon(r.daemon);
      setJiraToken(!!r.jiraToken);
      setJiraTokenReset(!!r.jiraTokenReset);
      setClaudeAccounts(r.claudeAccounts ?? []);
      setError(undefined);
      if (field) setDraft(({ [field]: _, ...rest }) => rest);
    } catch (e) {
      if (!quiet) setError((e as Error).message);
      if (rethrow) throw e;
    } finally {
      setSaving(false);
    }
  };

  const [pick, setPick] = useState(loadGroup);
  // Every way of opening Settings shows the stored group (one set while it was closed included).
  useEffect(() => void (open && setPick(loadGroup())), [open]);
  // Below md: false shows the list of groups, true the settings of the selected group.
  const [drilled, setDrilled] = useState(false);
  useEffect(() => {
    if (!open) return;
    setDrilled(takeLandOnGroup());
  }, [open]);
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());

  const rk = (sec: string, key: string, part: "label" | "hint") => t(`settings.row.${sec}.${key}.${part}` as Key);
  const row = (r: Row) => {
    if (!settings) return null;
    const id = `settings-${r.sec}-${r.key}`;
    const label = rk(r.sec, r.key, "label");
    // GH-984: the warm process is Claude only.
    const warmOff = r.sec === "git" && r.key === "commitMessageWarm" && settings.git.commitMessageEngine === "opencode";
    const hint = warmOff ? t("settings.git.warmOpenCode") : rk(r.sec, r.key, "hint");
    const value = (settings[r.sec] as Record<string, unknown>)[r.key];
    const patch = (v: unknown) => ({ [r.sec]: { [r.key]: v } }) as SettingsPatch;
    const marked = overriddenIn.has(`${r.sec}.${r.key}`);
    const described = `${id}-hint${marked ? ` ${id}-overridden-text` : ""}`;
    if (r.kind === "text") return <InstructionSetting key={id} id={id} label={label} hint={hint} value={value as string} placeholder={DEFAULT_COMMIT_INSTRUCTION} onSave={(next) => void save(patch(next))} />;
    if (r.kind === "list") return <ListSetting key={id} id={id} label={label} hint={hint} value={value as string[]} saving={saving} onSave={(next) => save(patch(next), undefined, true)} />;
    return (
      <div key={id} className="flex items-center gap-3 border-t py-2 max-md:min-h-11">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="block text-sm">{label}</label>
          <span id={`${id}-hint`} className="block text-muted-foreground text-xs">{hint}</span>
          {r.sec === "git" && r.key === "commitMessageOpenCodeModel" && settings.git.commitMessageEngine === "opencode" && !settings.git.commitMessageOpenCodeModel && (
            <span className="block text-warning text-xs" data-testid="settings-git-modelMissing">{t("settings.git.modelMissing")}</span>
          )}
          {marked && <OverriddenMarker id={`${id}-overridden`} onOpen={openProject} />}
        </div>
        {r.kind === "switch" ? (
          <Switch on={value === true} label={label} held={saving || warmOff} onToggle={(on) => void save(patch(on))} title={label} describedBy={described} testId={id} />
        ) : r.kind === "select" ? (
          <Select value={String(value)} onValueChange={(v) => v && void save(patch(r.parse ? r.parse(v) : v))}>
            <SelectTrigger id={id} aria-describedby={described} aria-label={label} data-testid={id} className="w-44 max-md:data-[size=default]:h-11">
              <SelectValue>{(v: string) => optionLabel(r.options.find((o) => o.value === v)) ?? v}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {r.options.map((o) => (
                <SelectItem key={o.value} value={o.value} data-testid={`${id}-${o.value}`}>
                  {optionLabel(o)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : r.kind === "line" ? (
          <input
            id={id}
            aria-describedby={described}
            type="text"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            placeholder={r.placeholder}
            value={draft[id] ?? String(value)}
            onChange={(e) => setDraft((d) => ({ ...d, [id]: e.target.value }))}
            onBlur={() => id in draft && void save(patch(draft[id]!.trim() || (r.key === "commitMessageModel" ? r.placeholder : "")), id)}
            onKeyDown={(e) => e.key === "Enter" && !isImeKey(e.nativeEvent) && (e.preventDefault(), e.currentTarget.blur())}
            className="h-8 w-44 min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:w-36"
            data-testid={id}
          />
        ) : (
          <input
            id={id}
            aria-describedby={described}
            type="number"
            inputMode="numeric"
            min={r.min}
            max={r.max}
            step={1}
            value={draft[id] ?? String(value)}
            onChange={(e) => setDraft((d) => ({ ...d, [id]: e.target.value }))}
            onBlur={() => id in draft && void save(patch(draft[id] === "" ? NaN : Number(draft[id])), id)}
            onKeyDown={(e) => e.key === "Enter" && !isImeKey(e.nativeEvent) && (e.preventDefault(), e.currentTarget.blur())} // preventDefault: on a phone the focus falls to Back and this Enter would click it
            className="h-8 w-16 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
            data-testid={id}
          />
        )}
      </div>
    );
  };
  /** Shown at the top of a group of daemon sections until the settings arrive. */
  const loading = !settings && !error && <p className="text-muted-foreground text-sm">{t("settings.loading")}</p>;
  /** A row of a settings section the daemon does not know (an older daemon lacks `performance`) is left out; a section left with no row is left out. */
  const daemonSection = (sec: DaemonSection, extra?: ReactNode) => {
    if (!settings) return null;
    const known = (r: Row) => !!settings[r.sec];
    const rows = sec.rows.filter(known);
    const advanced = (sec.advanced ?? []).filter(known);
    if (!rows.length && !advanced.length) return null;
    return (
      <section key={sec.id} aria-labelledby={`settings-${sec.id}`} className="flex flex-col" data-testid={`settings-${sec.id}`}>
        <h3 id={`settings-${sec.id}`} className="pb-1 font-medium text-[13px] text-muted-foreground">
          {t(sec.title)}
        </h3>
        {sec.intro && (
          <p className="pb-1 text-muted-foreground text-xs" data-testid={`settings-${sec.id}-intro`}>
            {t(sec.intro)}
          </p>
        )}
        {rows.map(row)}
        {extra}
        <AdvancedBlock id={sec.id} count={advanced.length}>
          {advanced.map(row)}
        </AdvancedBlock>
      </section>
    );
  };
  // Built only with a `git` section: a daemon without it shows no Commit message section.
  const projectInstruction = settings?.git && project && (
    <InstructionSetting
      id="settings-git-projectInstruction"
      label={t("settings.git.projectInstruction.label", { project: project.name })}
      hint={t("settings.git.projectInstruction.hint")}
      value={settings.git.commitMessageInstructions[project.cwd] ?? ""}
      placeholder={settings.git.commitMessageInstruction || DEFAULT_COMMIT_INSTRUCTION}
      onSave={(next) => {
        const { [project.cwd]: _, ...rest } = settings.git.commitMessageInstructions;
        void save({ git: { commitMessageInstructions: next ? { ...rest, [project.cwd]: next } : rest } });
      }}
    />
  );
  const jiraOverridden = (["url", "email", "template", "jql"] as const).filter((k) => overrides.jira?.[k]).map((k) => t(`jira.${k}` as Key)).join(", ");
  // One entry per group, in list order; `category` puts it under a heading. A group holds one or more sections.
  const groups: Group[] = [
    { id: "appearance", title: t("settings.group.appearance"), category: "App", body: <AppearanceSection app={settings?.app} request={request} /> },
    {
      id: "general",
      title: t("settings.group.general"),
      category: "App",
      body: (
        <>
          <SendingSection />
          <TimelineSection />
          <ScreenSection settings={settings} daemon={daemon} saving={saving} save={save} />
          <NotificationsSection push={push} settings={settings} daemon={daemon} saving={saving} save={save} />
          {onShortcuts && <KeyboardSection onShortcuts={onShortcuts} />}
          {onAddons && <AddonsSection onAddons={onAddons} />}
          <RecommendationsSection />
        </>
      ),
    },
    {
      id: "layout",
      title: t("settings.group.layout"),
      category: "App",
      body: (
        <>
          <SidebarSection />
          {onTabGrouping && <TabsSection grouping={tabGrouping ?? "project"} onGrouping={onTabGrouping} compact={tabCompact} onCompact={onTabCompact} autoClose={tabAutoClose} onAutoClose={onTabAutoClose} />}
          <ChangesSection />
        </>
      ),
    },
    {
      id: "sessions",
      title: t("settings.group.sessions"),
      category: "Sessions",
      body: (
        <>
          {loading}
          {daemonSection(SECTIONS.sessions)}
          {daemonSection(SECTIONS.features)}
          {daemonSection(SECTIONS.usage, <UsageRingRow />)}
        </>
      ),
    },
    { id: "orchestration", title: t("settings.section.orchestration"), category: "Sessions", body: <>{loading}{daemonSection(SECTIONS.orchestration)}</> },
    {
      id: "engines",
      title: t("settings.group.engines"),
      category: "Integrations",
      body: settings ? (
        <>
          {project && overrides.account !== undefined && side === LOCAL_SIDE && <OverriddenMarker id="settings-account-overridden" onOpen={openProject} />}
          <ClaudeAccountSection active={settings.claude?.account ?? ""} accounts={claudeAccounts} envToken={!!daemon?.claudeEnvToken} request={request} onResult={(r) => (setSettings(r.settings), setClaudeAccounts(r.claudeAccounts ?? []), setError(undefined))} onError={setError} onLogin={onLogin ?? (() => {})} />
          {daemonSection(SECTIONS.chrome)}
          {/* An older daemon has no `opencode` settings: no section. */}
          {settings.opencode && <OpenCodeSection opencode={settings.opencode} saving={saving} save={save} request={request} onProviders={() => onProvidersChanged?.("opencode")} />}
        </>
      ) : (
        loading
      ),
    },
    // GH-447: an older daemon has no `jira` settings: no group.
    ...(settings?.jira
      ? [{ id: "jira", title: "Jira", category: "Integrations" as const, body: <>{jiraOverridden && <OverriddenMarker id="settings-jira-overridden" what={jiraOverridden} onOpen={openProject} />}<JiraSection jira={settings.jira} tokenSet={jiraToken} tokenReset={jiraTokenReset} saving={saving} save={save} request={request} onResult={(r) => (setSettings(r.settings), setJiraToken(!!r.jiraToken), setJiraTokenReset(!!r.jiraTokenReset), setError(undefined))} onError={setError} /></> }]
      : []),
    {
      id: "files",
      title: t("settings.group.files"),
      category: "Integrations",
      body: (
        <>
          {loading}
          {daemonSection(SECTIONS.repositories)}
          {daemonSection(SECTIONS.commitMessage, projectInstruction)}
          {daemonSection(SECTIONS.history)}
          {/* GH-646: a daemon that lists editors (older ones and Sides have no `editor`). GH-1021: read-only for a browser not on the daemon machine. */}
          {settings?.editor && daemon?.editors && <OpenAppSection editor={settings.editor} readOnly={!onDaemonMachine()} saving={saving} request={request} onResult={(r) => (setSettings(r.settings), setDaemon(r.daemon), setError(undefined))} onError={setError} />}
        </>
      ),
    },
    { id: "sides", title: t("settings.group.sides"), category: "System" as const, body: <SidesSection sides={sides?.length ? sides : [{ id: LOCAL_SIDE, label: t("settings.sides.local"), state: "ready" }]} request={request} onError={setError} /> },
    // An older daemon has no `launcher` settings (GH-553): no group.
    ...(!settings || settings.launcher
      ? [{
      id: "launcher",
      title: t("settings.section.launcher"),
      category: "System" as const,
      body: (
        <>
          {loading}
          {daemon?.shortcut && <LauncherShortcutRow installed={daemon.shortcut.installed} request={request} onInstalled={(installed) => setDaemon((d) => d && { ...d, shortcut: { installed } })} onError={(m) => setError(m || undefined)} />}
          {daemonSection(SECTIONS.launcher, settings?.launcher && (
            <p className="border-t pt-2 text-muted-foreground text-xs" data-testid="settings-launcher-url">
              {t("settings.launcher.url", { port: String(settings.launcher.port) })}
            </p>
          ))}
        </>
      ),
    }]
      : []),
    {
      id: "help",
      title: t("settings.group.help"),
      category: "System",
      body: (
        <>
          {onRestartGuide && <GuideSection onRestart={onRestartGuide} />}
          <AboutSection daemonVersion={daemon?.version} update={update} onCheckUpdate={onCheckUpdate} request={request} />
          {settings?.performance && daemonSection(SECTIONS.performance, <PerformanceSection request={request} />)}
          <BrowserLogsSection />
        </>
      ),
    },
  ];
  const selected = groups.find((g) => g.id === pick) ?? groups[0]!;
  const choose = (id: string, focus = false) => {
    setPick(id);
    storeGroup(id);
    if (focus) tabRefs.current.get(id)?.focus();
  };
  const onListKey = (e: KeyboardEvent) => {
    const at = groups.findIndex((g) => g.id === selected.id);
    const to = e.key === "ArrowDown" ? (at + 1) % groups.length : e.key === "ArrowUp" ? (at - 1 + groups.length) % groups.length : e.key === "Home" ? 0 : e.key === "End" ? groups.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    choose(groups[to]!.id, true);
  };
  // Back from a drilled-in group: the focus returns to its entry in the list.
  const backRef = useRef<HTMLButtonElement>(null);
  // Drilling in below md hides the list, so the tapped group loses its focus (it fell to the dialog): the Back button takes it.
  // On desktop the Back button is not shown, focus() does nothing and the group keeps the focus.
  const drillIn = (id: string) => {
    choose(id);
    setDrilled(true);
    setTimeout(() => backRef.current?.focus(), 0);
  };
  const back = () => {
    setDrilled(false);
    setTimeout(() => tabRefs.current.get(selected.id)?.focus(), 0);
  };

  return (
    <ConfigDialog title={t("settings.title")} open={open} onClose={onClose} testId="settings-dialog">
      {error && <Banner kind="error">{error}</Banner>}
      {project && onProjectSettings && (
        <button type="button" onClick={onProjectSettings} className="flex h-7 items-center gap-1.5 self-start rounded-md px-1 text-sm underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-md:h-11" data-testid="settings-project-settings">
          <FolderCogIcon className="size-4" aria-hidden />
          {t("settings.projectSettings", { project: project.name })}
        </button>
      )}
      <div className="flex min-h-0 gap-4 md:h-[480px] max-md:flex-1" data-testid="settings-layout">
        <div role="tablist" aria-label={t("settings.groups")} aria-orientation="vertical" onKeyDown={onListKey} className={`flex w-40 shrink-0 flex-col gap-0.5 overflow-y-auto max-md:w-full ${drilled ? "max-md:hidden" : ""}`} data-testid="settings-groups">
          {groups.map((g, i) => [
            // A category heading is a visual divider only: the tablist holds tabs, and every tab name stands on its own.
            g.category !== groups[i - 1]?.category && (
              <div key={`cat-${g.category}`} aria-hidden="true" className={`px-3 pb-0.5 font-medium text-[11px] text-muted-foreground/70 uppercase tracking-wide max-md:pb-1 ${i ? "pt-2 max-md:pt-3" : ""}`} data-testid={`settings-category-${g.category.toLowerCase()}`}>
                {t(`settings.category.${g.category}`)}
              </div>
            ),
            <button
              key={g.id}
              ref={(el) => void (el ? tabRefs.current.set(g.id, el) : tabRefs.current.delete(g.id))}
              type="button"
              role="tab"
              id={`settings-tab-${g.id}`}
              aria-selected={g.id === selected.id}
              aria-controls="settings-panel"
              tabIndex={g.id === selected.id ? 0 : -1}
              onClick={() => drillIn(g.id)}
              className={`flex h-7 shrink-0 items-center rounded-md px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 ${g.id === selected.id ? "bg-accent text-foreground md:font-medium" : "text-muted-foreground hover:bg-accent/60"}`}
              data-testid={`settings-group-${g.id}`}
            >
              {g.title}
            </button>,
          ])}
        </div>
        <div role="tabpanel" id="settings-panel" aria-labelledby={`settings-tab-${selected.id}`} className={`flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-3 pl-0.5 ${drilled ? "" : "max-md:hidden"}`} data-testid="settings-panel">
          <button ref={backRef} type="button" onClick={back} className="flex h-11 items-center gap-1 self-start rounded-md pr-3 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:hidden" data-testid="settings-back">
            <ChevronLeftIcon className="size-4" />
            {t("settings.title")}
          </button>
          {selected.body}
        </div>
      </div>
    </ConfigDialog>
  );
}
