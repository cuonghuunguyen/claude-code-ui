// Prompt box toolbar (OpenCode prompt input v2): attach, model, effort, permission mode; context meter, send / stop on the right.
import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ENGINE_NAME } from "./engine-tag.tsx";
import { SessionEngineContext } from "./viewer.ts";
import { ArrowUpIcon, BotIcon, BrainIcon, CheckIcon, ChevronDownIcon, FilePenIcon, ListPlusIcon, ListTodoIcon, LoaderCircleIcon, MessageCircleQuestionIcon, PlugIcon, PlusIcon, SearchIcon, ShieldAlertIcon, ShieldBanIcon, ShieldCheckIcon, ShieldIcon, SlidersHorizontalIcon, SquareIcon, WifiOffIcon } from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import { Combobox } from "@base-ui/react/combobox";
import { t, useT, type Key } from "./i18n.ts";
import { keyText } from "./shortcuts.ts";
import { count, offer } from "./recommendations.ts";
import type { SendMode } from "./send-mode.ts";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ALL_CAPABILITIES, permissionModesFor, type AgentInfo, type ContextUsage, type Effort, type EngineCapabilities, type ModelInfo, type PermissionMode } from "@claude-ui/protocol";
import { usePhone } from "./lib/use-narrow.ts";
import { SlotImage, useSendIcon } from "./slots.tsx";
import { ContextMeter } from "./context-meter.tsx";
import type { Totals } from "./status-bar.tsx";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Claude Code's names for the modes (config is OpenCode's); `short` fits the toolbar on a phone. */
export const MODE_LABEL: Record<PermissionMode, { label: Key; short: Key; Icon: typeof ShieldIcon }> = {
  config: { label: "app.toolbar.mode.config", short: "app.toolbar.modeShort.config", Icon: SlidersHorizontalIcon },
  default: { label: "app.toolbar.mode.default", short: "app.toolbar.modeShort.default", Icon: ShieldIcon },
  acceptEdits: { label: "app.toolbar.mode.acceptEdits", short: "app.toolbar.modeShort.acceptEdits", Icon: FilePenIcon },
  plan: { label: "app.toolbar.mode.plan", short: "app.toolbar.modeShort.plan", Icon: ListTodoIcon },
  bypassPermissions: { label: "app.toolbar.mode.bypassPermissions", short: "app.toolbar.modeShort.bypassPermissions", Icon: ShieldAlertIcon },
  auto: { label: "app.toolbar.mode.auto", short: "app.toolbar.modeShort.auto", Icon: ShieldCheckIcon },
  dontAsk: { label: "app.toolbar.mode.dontAsk", short: "app.toolbar.modeShort.dontAsk", Icon: ShieldBanIcon },
};

export const EFFORT_LABEL: Record<Effort, Key> = {
  default: "app.toolbar.effort.default",
  low: "app.toolbar.effort.low",
  medium: "app.toolbar.effort.medium",
  high: "app.toolbar.effort.high",
  xhigh: "app.toolbar.effort.xhigh",
  max: "app.toolbar.effort.max",
};

/** Shift+Tab: the next mode in Claude Code's order, wrapping around. Don't ask is only chosen from the picker: a silently denying mode must not be entered by accident. */
export const nextMode = (modes: PermissionMode[], mode: PermissionMode) => {
  const cycle: PermissionMode[] = modes.filter((m) => m !== "dontAsk");
  return cycle[(cycle.indexOf(mode) + 1) % cycle.length] ?? mode;
};

/** OpenCode shows agent names capitalized (build -> Build). */
/** OpenCode's default primary agent: shown until the session reports its agent. */
export const DEFAULT_AGENT = "build";
export const agentLabel = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** Shift+Tab in a session with agents: the next agent in the Engine's order, wrapping around; an unknown current agent gives the first. */
export const nextAgent = (agents: string[], agent: string) => (agents.length ? agents[(agents.indexOf(agent) + 1) % agents.length]! : agent);

/** "Default (recommended)" -> "Default model": the picker label on a phone, where the toolbar has no room for the note. Only that note goes; one that names the model (a context size) stays. "Default" alone would read like the effort chooser beside it. */
export const shortModel = (name: string) => {
  const short = name.replace(/\s*\(recommended\)\s*$/i, "") || name;
  return short === "Default" ? t("app.toolbar.defaultModel") : short;
};

/** The modes a session offers now: SessionInfo.permissionModes is from the last reply; auto follows the current model, which another client can change. `caps`: the session's Engine. */
export const modesOf = (offered: PermissionMode[], model: string, models: ModelInfo[], caps: EngineCapabilities = ALL_CAPABILITIES) =>
  offered.length && models.length ? permissionModesFor({ allowBypass: offered.includes("bypassPermissions"), supportsAuto: models.some((m) => m.value === model && m.supportsAutoMode), modes: caps.permissionModes }) : offered;

/** The model's effort levels plus "default"; none when the model does not support effort or the Engine has no effort (the chooser is hidden). */
export function effortOptions(models: ModelInfo[], model: string, caps: EngineCapabilities = ALL_CAPABILITIES): Effort[] {
  if (!caps.effort) return [];
  const m = models.find((x) => x.value === model);
  return m?.supportsEffort && m.supportedEffortLevels?.length ? ["default", ...m.supportedEffortLevels] : [];
}

// OpenCode ghost-muted ButtonV2: 28px (44px on touch screens), padding 0 11px, 13px/20px weight 440, focus outline 2px offset 2px.
// Focus outline uses --info (3:1 on every surface; OpenCode's #7698fd is 2.8:1 on white). `!`: SelectTrigger's data-[size] height has higher specificity.
const FOCUS = "outline-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info";
export const GHOST = `h-7! cursor-pointer gap-1.5 rounded-md border-0 bg-transparent px-[11px] text-muted-foreground text-sm font-normal tracking-[-0.04px] hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground pointer-coarse:h-11! dark:bg-transparent ${FOCUS}`;

/** Consecutive items of one group, in order; items without a group form runs of their own. */
const runs = <T extends string>(items: ChooserItem<T>[]) =>
  items.reduce<[string | undefined, ChooserItem<T>[]][]>((acc, i) => {
    const last = acc.at(-1);
    if (last && last[0] !== undefined && last[0] === i.group) last[1].push(i);
    else if (last && i.group === undefined && last[0] === undefined) last[1].push(i);
    else acc.push([i.group, [i]]);
    return acc;
  }, []);

/** Rich popup row (project, tab): 28px, 44px on touch; grows with a second line of text. */
export const ROW = "min-h-7 cursor-pointer gap-2 rounded-sm py-1 pr-8 pl-3 font-normal pointer-coarse:min-h-11 data-[selected]:font-medium";

/** `group`: consecutive items of one group sit under its label (OpenCode: the provider). */
export type ChooserItem<T extends string> = { value: T; label: string; trigger?: ReactNode; description?: string; group?: string };

export function Chooser<T extends string>({
  label,
  value,
  items,
  onChange,
  icon,
  testId,
  className = "",
  footer,
}: {
  label: string;
  /** Below the groups, not an option (GH-679: the model picker's link to the providers); gets a function that closes the popup. */
  footer?: (close: () => void) => ReactNode;
  value: T;
  items: ChooserItem<T>[];
  onChange: (v: T) => void;
  icon?: ReactNode;
  testId: string;
  className?: string;
}) {
  const current = items.find((i) => i.value === value);
  // The name starts with the visible text (WCAG 2.5.3 Label in Name), then says what the control sets.
  const visible = typeof current?.trigger === "string" ? current.trigger : (current?.label ?? value);
  // Typeahead on a closed trigger commits with reason "none", like the reset below; it is told apart by the key press
  // on the trigger in the same task (Base UI matches synchronously in its keydown handler).
  const typed = useRef(false);
  const [open, setOpen] = useState(false);
  return (
    // Only the user's pick or typeahead: when the items change and drop the value for a render, Base UI resets to the value
    // the picker mounted with (reason "none", no key), e.g. Don't ask after a model switch left Auto mode (GH-46).
    <Select
      items={items}
      open={open}
      onOpenChange={setOpen}
      value={value}
      onValueChange={(v, { reason }) => (reason === "item-press" || (reason === "none" && typed.current)) && v !== null && v !== value && onChange(v as T)}
    >
      <SelectTrigger
        onKeyDownCapture={(e) => {
          if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
          typed.current = true;
          setTimeout(() => (typed.current = false));
        }}
        aria-label={`${visible}, ${label}`} title={`${label}: ${current?.label ?? value}`} data-testid={testId} className={`${GHOST} min-w-0 ${className}`}>
        {icon}
        <SelectValue className="truncate">{(v: T) => items.find((i) => i.value === v)?.trigger ?? items.find((i) => i.value === v)?.label ?? v}</SelectValue>
      </SelectTrigger>
      {/* OpenCode menu-v2: 2px padding, radius 12 (Select popup); item 28px (44px on touch), padding 0 12px, radius 4; selected item weight 530 in the accent colour.
          `data-[selected]`: Base UI sets data-selected="", shadcn's data-selected: variant needs "true". */}
      <SelectContent alignItemWithTrigger={false} side="top" align="start" className="max-h-[min(20rem,var(--available-height))] w-auto min-w-44 p-0.5" footer={footer?.(() => setOpen(false))}>
        {runs(items).map(([group, run]) => {
          const rows = run.map((i) => (
            <SelectItem
              key={i.value}
              value={i.value}
              title={i.description}
              className="h-7 cursor-pointer gap-2 rounded-sm py-0 pr-8 pl-3 font-normal pointer-coarse:h-11 data-[selected]:font-medium data-[selected]:**:text-info!"
            >
              {i.label}
            </SelectItem>
          ));
          return group === undefined ? rows : (
            <SelectGroup key={`${group}:${run[0]!.value}`} className="p-0">
              <SelectLabel className="px-3 py-1 text-xs text-muted-foreground">{group}</SelectLabel>
              {rows}
            </SelectGroup>
          );
        })}
      </SelectContent>
    </Select>
  );
}

/** What the model picker of an OpenCode list adds below the models (GH-679). */
export type ModelFooterProps = { error?: string; onRetry: () => void; onConnect: () => void };

/** The picker footer: why the list failed (with Retry), and the way to connect a provider, which closes the picker. */
export function ModelFooter({ error, onRetry, onConnect, close }: ModelFooterProps & { close: () => void }) {
  const t = useT();
  const row = "h-7 w-full cursor-pointer justify-start gap-2 rounded-sm px-3 text-sm font-normal text-muted-foreground pointer-coarse:h-11";
  return (
    <div className="flex flex-col">
      {error !== undefined && (
        <div className="flex items-center gap-2 px-3 py-1">
          <p role="alert" className="min-w-0 flex-1 text-xs text-destructive">{t("app.toolbar.modelsFailed", { message: error })}</p>
          <Button type="button" variant="ghost" size="sm" data-testid="models-retry" className="h-7 shrink-0 pointer-coarse:h-11" onClick={onRetry}>
            {t("app.toolbar.modelsRetry")}
          </Button>
        </div>
      )}
      <Button type="button" variant="ghost" size="sm" data-testid="models-connect" className={row} onClick={() => (close(), onConnect())}>
        <PlugIcon aria-hidden className="size-4" />
        {t("app.toolbar.modelsConnect")}
      </Button>
    </div>
  );
}

/** The model chooser shows a search field from this many models on (provider lists are long, GH-680). */
export const SEARCH_FROM = 8;

/** Model chooser (GH-680): the Chooser's trigger and rows, plus a search field in the popup over the model name, id and provider. Below SEARCH_FROM items it is a plain Chooser (no field to find a model among a few). */
export function ModelChooser(props: { label: string; value: string; items: ChooserItem<string>[]; onChange: (v: string) => void; testId: string; className?: string; /** GH-679: below the list, pinned outside the scroll area, also while the search finds nothing; gets a function that closes the popup. */ footer?: (close: () => void) => ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (props.items.length < SEARCH_FROM) return <Chooser {...props} />;
  const { label, value, items, onChange, testId, className = "", footer } = props;
  const current = items.find((i) => i.value === value);
  const visible = typeof current?.trigger === "string" ? current.trigger : (current?.label ?? value);
  const groups = runs(items).map(([group, run]) => ({ value: `${group ?? ""}:${run[0]!.value}`, name: group, items: run }));
  const matches = (i: ChooserItem<string>, q: string) => {
    const n = q.trim().toLowerCase();
    return !n || [i.label, i.value, i.group ?? ""].some((x) => x.toLowerCase().includes(n));
  };
  return (
    <Combobox.Root
      open={open}
      onOpenChange={setOpen}
      items={groups}
      value={current ?? null}
      onValueChange={(v: ChooserItem<string> | null) => v && v.value !== value && onChange(v.value)}
      itemToStringLabel={(i: ChooserItem<string>) => i.label}
      isItemEqualToValue={(a: ChooserItem<string>, b: ChooserItem<string>) => a.value === b.value}
      filter={matches}
      autoHighlight
    >
      <Combobox.Trigger aria-label={`${visible}, ${label}`} title={`${label}: ${current?.label ?? value}`} data-testid={testId} className={`${GHOST} flex min-w-0 items-center justify-between ${className}`}>
        <span className="truncate">{current?.trigger ?? current?.label ?? value}</span>
        <ChevronDownIcon aria-hidden className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner side="top" align="start" sideOffset={4} collisionPadding={16} className="isolate z-50">
          <Combobox.Popup className="flex max-h-[min(24rem,var(--available-height))] w-72 max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col overflow-hidden rounded-2xl border bg-popover p-0.5 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <div className="flex shrink-0 items-center gap-2 border-b px-3">
              <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <Combobox.Input
                type="search"
                autoComplete="off"
                aria-label={t("app.toolbar.modelSearch")}
                placeholder={t("app.toolbar.modelSearch")}
                data-testid="model-search"
                className="h-9 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:h-8 md:text-sm pointer-coarse:h-11"
              />
            </div>
            <Combobox.Empty className="px-3 py-3 text-muted-foreground empty:hidden">{t("app.toolbar.modelSearchEmpty")}</Combobox.Empty>
            <Combobox.List className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
              {(g: (typeof groups)[number]) => (
                <Combobox.Group key={g.value} items={g.items} className="p-0">
                  {g.name !== undefined && <Combobox.GroupLabel data-slot="select-label" className="px-3 py-1 text-xs text-muted-foreground">{g.name}</Combobox.GroupLabel>}
                  <Combobox.Collection>
                    {(i: ChooserItem<string>) => (
                      <Combobox.Item
                        key={i.value}
                        value={i}
                        title={i.description}
                        className="relative flex h-7 w-full cursor-pointer items-center gap-2 rounded-sm py-0 pr-8 pl-3 font-normal outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-[selected]:font-medium data-[selected]:text-info pointer-coarse:h-11"
                      >
                        <span className="truncate">{i.label}</span>
                        <Combobox.ItemIndicator className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
                          <CheckIcon aria-hidden className="size-4" />
                        </Combobox.ItemIndicator>
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
            {footer && <div data-slot="select-footer" className="shrink-0 border-t bg-popover pt-0.5">{footer(() => setOpen(false))}</div>}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

/** Permission mode chooser: in the prompt toolbar and in the tray of the permission and question panels (GH-145). */
export function ModePicker({ mode, modes, onMode, className = "shrink-0", shortcut = true, cycles = true }: { mode: PermissionMode; modes: PermissionMode[]; onMode: (mode: PermissionMode) => void; className?: string; /** Shift+Tab cycles the mode only in the prompt textarea: the panels pass false. */ shortcut?: boolean; /** False when Shift+Tab cycles agents instead (the Engine has agents): the name drops "(Shift+Tab)". */ cycles?: boolean }) {
  const t = useT();
  const all = modes.includes(mode) ? modes : [mode, ...modes];
  const Mode = MODE_LABEL[mode].Icon;
  return (
    <Chooser
      label={shortcut && cycles ? t("app.toolbar.permissionModeKey") : t("app.toolbar.permissionMode")}
      testId="mode-select"
      value={mode}
      onChange={onMode}
      icon={<Mode className="size-4" />}
      items={all.map((m) => ({ value: m, label: t(MODE_LABEL[m].label), trigger: <span><span className="@2xl:hidden">{t(MODE_LABEL[m].short)}</span><span className="hidden @2xl:inline">{t(MODE_LABEL[m].label)}</span></span> }))}
      className={className}
    />
  );
}

/** Agent chooser (Engines with `agents`, OpenCode): the primary agents the session can run as. Shift+Tab cycles them in the prompt box. */
const RETRY = "\0retry";
/** The chooser shows the current agent while the list is unknown or failed to load; a failed list adds a "Retry" entry (never no chooser). */
export function AgentPicker({ agent, agents, onAgent, onRetry, className = "shrink-0", shortcut = true }: { agent: string; agents: AgentInfo[]; onAgent: (agent: string) => void; /** Given when the list failed to load: a "Retry" entry asks again. */ onRetry?: () => void; className?: string; shortcut?: boolean }) {
  const t = useT();
  const all = agents.some((a) => a.name === agent) ? agents : [{ name: agent }, ...agents];
  return (
    <Chooser
      label={shortcut ? t("app.toolbar.agentKey") : t("app.toolbar.agent")}
      testId="agent-select"
      value={agent}
      onChange={(v) => (v === RETRY ? onRetry?.() : onAgent(v))}
      icon={<BotIcon className="size-4" />}
      items={[...all.map((a) => ({ value: a.name, label: agentLabel(a.name), description: (a as AgentInfo).description })), ...(onRetry ? [{ value: RETRY, label: t("app.toolbar.agentRetry") }] : [])]}
      className={className}
    />
  );
}

export function PromptToolbar(props: {
  models: ModelInfo[];
  /** OpenCode's model list: a footer in the model picker with the link to its providers and, after a failed load, the error with Retry (GH-679). */
  modelFooter?: ModelFooterProps;
  /** The session's Engine flags; none (new-session draft) = all. */
  caps?: EngineCapabilities;
  model: string;
  onModel: (model: string) => void;
  effort: Effort;
  onEffort: (effort: Effort) => void;
  mode: PermissionMode;
  modes: PermissionMode[];
  onMode: (mode: PermissionMode) => void;
  /** OpenCode agents (Engine flag `agents`): the agent the session runs as, the primary agents to choose from, the choice. The chooser shows when the list is not empty. */
  agent?: string;
  agentList?: AgentInfo[];
  onAgent?: (agent: string) => void;
  /** The agent list failed to load: the chooser offers a retry. */
  agentsFailed?: boolean;
  onRetryAgents?: () => void;
  onAttach: (files: File[]) => void;
  /** Agents button (session view), after the choosers. */
  agents?: ReactNode;
  /** Context window meter left of send; hidden until the session reports its usage. */
  usage?: ContextUsage;
  /** Session token totals for the context breakdown. */
  stats?: Totals;
  /** What the send button shows: the session state, or `disconnected` while the daemon is unreachable. */
  state: SendState;
  /** Text or images are in the prompt box: idle it sends, during a turn it steers (or queues, see `sendMode`). */
  hasInput: boolean;
  onSend: () => void;
  /** Given (session view): while a turn runs and the box has input, queues the message (GH-77); the send button does it when `sendMode` is queue. */
  onQueue?: () => void;
  /** What Enter and the send button do while a turn runs and `onQueue` is given: the Sending setting. */
  sendMode?: SendMode;
  /** Bash mode: the send button queues a shell command (no steer). */
  shell?: boolean;
  onStop: () => void;
  /** The focused send button became disabled (stopped or sent from the keyboard, disconnected): focus goes back to the prompt box. */
  onFocusLost: () => void;
}) {
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  // Keep the current value selectable while the list loads or if it is not in the list.
  const models = props.models.some((m) => m.value === props.model) ? props.models : [{ value: props.model, displayName: props.model, description: "" }, ...props.models];
  const efforts = effortOptions(props.models, props.model, props.caps);
  const phone = usePhone();
  const showAgents = !!props.onAgent && !!props.caps?.agents;
  const effort = efforts.includes(props.effort) ? props.effort : "default";
  const modelItems = models.map((m) => ({
    value: m.value,
    label: m.displayName,
    description: m.description,
    group: m.group,
    trigger:
      shortModel(m.displayName) === m.displayName ? undefined : (
        <span>
          <span className="sm:hidden">{shortModel(m.displayName)}</span>
          <span className="max-sm:hidden">{m.displayName}</span>
        </span>
      ),
  }));
  return (
    // Phone (below sm): one row, attach, settings chip, agents, then the context ring and send on the right (GH-166).
    <div className="@container flex items-end gap-1 px-2 py-2 pointer-coarse:gap-2 pointer-coarse:py-1" data-testid="prompt-toolbar" data-part="prompt-toolbar">
      {/* flex-wrap: on a narrow screen a chooser moves to the next row at its full width; nothing shrinks away the model name. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 pointer-coarse:gap-2 max-sm:flex-nowrap">
        <button
          type="button"
          aria-label={t("app.toolbar.attach")}
          title={t("app.toolbar.attach")}
          data-testid="attach"
          className={`${GHOST} flex w-7 shrink-0 items-center justify-center px-0! pointer-coarse:w-11`}
          onClick={() => (offer("filePaste", { n: count("attach") }), file.current?.click())}
        >
          <PlusIcon className="size-4" />
        </button>
        {/* No `accept`: any file; on a phone this opens the native picker (camera, photos, files). */}
        <input
          ref={file}
          type="file"
          multiple
          hidden
          data-testid="attach-input"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) props.onAttach(files);
          }}
        />
        {phone ? (
          <SettingsChip {...props} models={models} efforts={efforts} effort={effort} modelFooter={props.modelFooter} modelItems={modelItems} showAgents={showAgents} />
        ) : (
          <>
            {showAgents && <AgentPicker agent={props.agent ?? DEFAULT_AGENT} agents={props.agentList ?? []} onAgent={props.onAgent!} onRetry={props.agentsFailed ? props.onRetryAgents : undefined} />}
            <ModePicker mode={props.mode} modes={props.modes} onMode={props.onMode} cycles={!showAgents} />
            <ModelChooser label={t("app.toolbar.model")} testId="session-model" value={props.model} onChange={props.onModel} items={modelItems} className="max-w-55" footer={props.modelFooter && ((close) => <ModelFooter {...props.modelFooter!} close={close} />)} />
            {efforts.length > 0 && <EffortPicker efforts={efforts} effort={effort} onEffort={props.onEffort} />}
          </>
        )}
        {props.agents}
      </div>
      <div className="flex items-end gap-1 pointer-coarse:gap-2">
        {props.usage && <ContextMeter usage={props.usage} stats={props.stats} />}
        <SendButton steering={props.caps?.steering !== false} state={props.state} hasInput={props.hasInput} onSend={props.onSend} onQueue={props.onQueue} sendMode={props.sendMode} shell={props.shell} onStop={props.onStop} onFocusLost={props.onFocusLost} />
      </div>
    </div>
  );
}

function EffortPicker({ efforts, effort, onEffort, className = "shrink-0" }: { efforts: Effort[]; effort: Effort; onEffort: (e: Effort) => void; className?: string }) {
  const t = useT();
  return <Chooser label={t("app.toolbar.thinkingEffort")} testId="effort-select" value={effort} onChange={onEffort} icon={<BrainIcon className="size-4" />} items={efforts.map((e) => ({ value: e, label: t(EFFORT_LABEL[e]) }))} className={className} />;
}

/** Phone toolbar (GH-166): mode, model and effort behind one chip, so the toolbar is one row. The chip always shows the permission mode (Plan and Bypass matter for safety); the popover stacks the three choosers. */
function SettingsChip({ models, model, mode, modes, onMode, onModel, onEffort, efforts, effort, modelItems, modelFooter, showAgents, agent = DEFAULT_AGENT, agentList = [], onAgent, agentsFailed, onRetryAgents }: {
  modelFooter?: ModelFooterProps;
  models: ModelInfo[]; model: string; mode: PermissionMode; modes: PermissionMode[]; onMode: (m: PermissionMode) => void; onModel: (m: string) => void; onEffort: (e: Effort) => void;
  efforts: Effort[]; effort: Effort; modelItems: ChooserItem<string>[]; showAgents: boolean; agent?: string; agentList?: AgentInfo[]; onAgent?: (a: string) => void; agentsFailed?: boolean; onRetryAgents?: () => void;
}) {
  const t = useT();
  const Mode = MODE_LABEL[mode].Icon;
  const name = models.find((m) => m.value === model)?.displayName ?? model;
  const visible = `${showAgents ? `${agentLabel(agent)} · ` : ""}${t(MODE_LABEL[mode].short)} · ${shortModel(name)}`;
  // The name starts with the visible text (WCAG 2.5.3), then lists every setting the chip opens.
  const label = `${t("app.toolbar.sessionSettingsLabel", { visible, mode: t(MODE_LABEL[mode].label), model: name })}${efforts.length ? t("app.toolbar.sessionSettingsEffort", { effort: t(EFFORT_LABEL[effort]) }) : ""}${showAgents ? t("app.toolbar.sessionSettingsAgent", { agent: agentLabel(agent) }) : ""}`;
  const wide = "w-full max-w-none justify-start max-sm:h-11!";
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={label} title={label} data-testid="session-settings" className={`${GHOST} flex min-w-0 shrink items-center`}>
        <Mode aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{visible}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={6} className="z-50">
          <Popover.Popup
            data-testid="session-settings-popup"
            aria-label={t("app.toolbar.sessionSettings")}
            className="flex w-64 max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col gap-1 rounded-2xl border bg-popover p-1 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
          >
            {showAgents && <AgentPicker agent={agent} agents={agentList} onAgent={onAgent!} onRetry={agentsFailed ? onRetryAgents : undefined} shortcut={false} className={wide} />}
            <ModePicker mode={mode} modes={modes} onMode={onMode} shortcut={false} className={wide} />
            <ModelChooser label={t("app.toolbar.model")} testId="session-model" value={model} onChange={onModel} items={modelItems} className={wide} footer={modelFooter && ((close) => <ModelFooter {...modelFooter} close={close} />)} />
            {efforts.length > 0 && <EffortPicker efforts={efforts} effort={effort} onEffort={onEffort} className={wide} />}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export type SendState = "idle" | "running" | "needs_input" | "disconnected";

const SEND_BASE = `relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-linear-to-b from-white/20 to-transparent shadow-button-contrast ${FOCUS} disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:size-11 max-md:size-11`;

/** OpenCode send/stop button plus the session state: spinner while running, warning color while Claude waits for an answer. */
/** The tooltip above the send button while the box has input and a turn runs: Enter does the setting's action, Alt+Enter the other (none without a queue). A shell command can only queue. */
export function sendHint({ steer, canQueue, queue, shell }: { steer: boolean; canQueue: boolean; queue: boolean; shell?: boolean }): string {
  if (!steer || !canQueue) return "";
  const alt = keyText("alt+enter");
  const enter = keyText("enter");
  if (shell) return t("app.toolbar.hintQueueCommand", { enter });
  return t(queue ? "app.toolbar.hintQueueSteer" : "app.toolbar.hintSteerQueue", { enter, alt });
}

function SendButton({ steering = true, state, hasInput, onSend, onQueue, sendMode = "steer", shell, onStop, onFocusLost }: { steering?: boolean; state: SendState; hasInput: boolean; onSend: () => void; onQueue?: () => void; sendMode?: SendMode; shell?: boolean; onStop: () => void; onFocusLost: () => void }) {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const disabled = state === "disconnected" || (state === "idle" && !hasInput);
  // Chrome blurs a focused button the moment it is disabled, inside React's commit: React drops the event (native listener) and the
  // prompt box's callback ref is detached until the commit ends (microtask). Firefox and jsdom keep focus on the disabled button (layout effect).
  const lost = useRef(onFocusLost);
  lost.current = onFocusLost;
  useEffect(() => {
    const b = ref.current!;
    const out = (e: FocusEvent) => b.disabled && !e.relatedTarget && queueMicrotask(() => lost.current());
    b.addEventListener("focusout", out);
    return () => b.removeEventListener("focusout", out);
  }, []);
  useLayoutEffect(() => {
    if (disabled && document.activeElement === ref.current) lost.current();
  }, [disabled]);
  const busy = state === "running" || state === "needs_input";
  const steer = busy && hasInput;
  // The Stop label names the session's Engine (GH-1102).
  const engine = ENGINE_NAME[use(SessionEngineContext)];
  // Steering and queueing are both the "send" while busy; queue only when the box can queue and the setting says so.
  const queue = steer && !!onQueue && sendMode === "queue";
  const verb = queue ? t("app.toolbar.queue") : t("app.toolbar.steer");
  const [label, key] =
    state === "disconnected"
      ? [t("app.toolbar.disconnected"), ""]
      : state === "idle"
        ? [t("app.toolbar.send"), " (Enter)"]
        : [t(state === "running" ? "app.toolbar.working" : "app.toolbar.needsInput", { engine, action: steer ? verb : t("app.toolbar.stop") }), steer ? " (Enter)" : " (Esc)"];
  const sendImage = useSendIcon();
  const Icon = state === "disconnected" ? WifiOffIcon : busy && !steer ? SquareIcon : queue ? ListPlusIcon : ArrowUpIcon;
  // The hint above the button: Enter does the setting's mode, Alt+Enter the other (only when the box can queue).
  const hint = sendHint({ steer, canQueue: !!onQueue && steering, queue, shell });
  const button = (
    <button
      type="button"
      aria-label={label}
      title={hint ? undefined : label + key}
      data-state={state}
      data-testid={busy && !steer ? "toolbar-stop" : "send"}
      data-part={busy && !steer ? undefined : "send"}
      ref={ref}
      disabled={disabled}
      className={`${SEND_BASE} ${state === "needs_input" ? "bg-warning text-background motion-safe:animate-pulse" : "bg-send text-primary-foreground"}`}
      onClick={queue ? onQueue : steer || state === "idle" ? onSend : onStop}
    >
      {state === "running" && <LoaderCircleIcon aria-hidden className="absolute size-5.5 animate-spin opacity-60 motion-reduce:animate-none pointer-coarse:size-8" />}
      {state === "needs_input" && !steer ? (
        <MessageCircleQuestionIcon aria-hidden className="size-4" />
      ) : Icon === ArrowUpIcon && sendImage ? (
        <SlotImage url={sendImage} className="size-4" />
      ) : (
        <Icon aria-hidden className={Icon === SquareIcon ? "size-2.5 fill-current" : state === "running" ? "size-3" : "size-4"} />
      )}
    </button>
  );
  return (
    <>
    {/* Steering or queueing: the send button is that action, so Stop (Esc, which a phone has not) gets its own button (GH-165). */}
    {steer && (
      <button type="button" aria-label={t("app.toolbar.stop")} title={t("app.toolbar.stopKey")} data-testid="toolbar-stop" className={`${SEND_BASE} bg-secondary text-secondary-foreground`} onClick={onStop}>
        <SquareIcon aria-hidden className="size-2.5 fill-current" />
      </button>
    )}
    {/* One tree whether or not there is a hint: the button must stay mounted (its focus handling holds the element). */}
    <TooltipProvider>
      <Tooltip disabled={!hint}>
        <TooltipTrigger render={button} />
        <TooltipContent side="top" data-testid="send-hint">{hint}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
    </>
  );
}
