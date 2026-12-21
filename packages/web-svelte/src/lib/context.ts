// Typed context keys: one per React context of packages/web/src. A Svelte component reads `X.get()` at init and a provider calls `X.set(value)` at init.
// `get()` returns the fallback (React's createContext default) where no provider is above.
//
// Reactive values: a React context value changes per render, a Svelte context value is set once. A context whose value changes holds a `Ref<T>`
// (`{ get current() }`, typically over `$state`/`$derived`), and a reader uses `.get().current` inside `$derived`/templates. Functions and stable objects are stored as they are.
import type { AddonApi, AddonCommandRun, AddonsState } from "@web/addons.ts";
import type { MediaLoader } from "@web/media.ts";
import type { AvatarColor } from "@web/tabs.ts";
import type { OpenExternal } from "@web/open-external-menu.ts";
import type { ThemeSlots } from "@web/themes.ts";
import type { OpenViewer } from "@web/viewer.ts";
import type { AgentLinks } from "@web/workers.ts";
import type { ContinuedLink, Engine, SideInfo } from "@claude-ui/protocol";
import { getContext, hasContext, setContext } from "svelte";

/** A value that changes over time. Provide `{ get current() { return state; } }`. */
export type Ref<T> = { readonly current: T };
/** A static value as a Ref (for fallbacks). */
export const constant = <T>(value: T): Ref<T> => ({ current: value });

export type ContextKey<T> = { set: (value: T) => T; get: () => T; has: () => boolean };

export function context<T>(name: string): ContextKey<T | undefined>;
export function context<T>(name: string, fallback: T): ContextKey<T>;
export function context<T>(name: string, fallback?: T): ContextKey<T | undefined> {
  const key = Symbol(name);
  return {
    set: (value) => setContext(key, value),
    get: () => (hasContext(key) ? getContext<T>(key) : fallback),
    has: () => hasContext(key),
  };
}

// --- tool-card (CwdContext), sides (SideLabel, SideState), tabs-bar (AvatarColors) ---
export const CwdContext = context<Ref<string>>("Cwd", constant(""));
export const SideLabel = context<(cwd: string) => { label: string; short: string; icon?: string } | undefined>("SideLabel", () => undefined);
export const SideState = context<{ of: (cwd: string) => SideInfo | undefined; act: (side: string, setup?: "needed" | "updateRemote") => void }>("SideState", { of: () => undefined, act: () => {} });
export const AvatarColors = context<Ref<Map<string, AvatarColor>>>("AvatarColors", constant(new Map()));

// --- addons ---
export const AddonsContext = context<Ref<AddonsState>>("Addons", constant({ addons: [], picks: {} }));
export const AddonApiContext = context<AddonApi>("AddonApi", { insert() {}, status() {}, toast() {}, refused() {}, log() {} });
export const AddonStatusContext = context<Ref<Record<string, Record<string, string>>>>("AddonStatus", constant({}));
export const AddonCommandContext = context<(sessionId: string, c: AddonCommandRun) => void>("AddonCommand", () => {});
export const SlotsContext = context<Ref<ThemeSlots | undefined>>("Slots", constant(undefined));

// --- media, viewer, open-external ---
export const MediaContext = context<MediaLoader>("Media");
export const OpenExternalContext = context<Ref<OpenExternal | undefined>>("OpenExternal", constant(undefined));
export const ViewerContext = context<OpenViewer>("Viewer");
export const PlanTabContext = context<() => void>("PlanTab");
export const BackgroundShellContext = context<(toolUseId: string) => Promise<unknown>>("BackgroundShell");
export const InlineMoveContext = context<Ref<boolean>>("InlineMove", constant(false));
export const SessionEngineContext = context<Ref<Engine>>("SessionEngine", constant<Engine>("claude"));
export const AllowDeniedContext = context<(toolUseId: string) => Promise<unknown>>("AllowDenied");
export const AlwaysAllowDeniedContext = context<(toolUseId: string, scope: "session" | "local") => Promise<unknown>>("AlwaysAllowDenied");
export const InlineStepContext = context<Ref<boolean>>("InlineStep", constant(false));
export const LocalSettingsFileContext = context<() => Promise<string>>("LocalSettingsFile");

// --- markdown fences ---
export const DetailsStreamingContext = context<Ref<boolean>>("DetailsStreaming", constant(false));
export const VisualizeContext = context<Ref<boolean>>("Visualize", constant(false));
export const VisualizeReadContext = context<(path: string, cwd: string) => Promise<string>>("VisualizeRead");
export const VisualizeAnswerContext = context<(text: string) => void>("VisualizeAnswer");
export const RunInTerminalContext = context<(command: string) => void>("RunInTerminal");
export const FileLinkContext = context<(path: string, line?: number) => void>("FileLink");
export const FileBaseContext = context<{ base: string; root: string }>("FileBase");
export const FileImageContext = context<(path: string, cwd: string) => Promise<string>>("FileImage");

// --- transcript ---
export const StopRunContext = context<(id: string) => Promise<unknown> | void>("StopRun");
export const ClaudeLoginContext = context<() => void>("ClaudeLogin");
export const QuoteContext = context<(quote: string) => void>("Quote");
/** `link`: where session `sessionId` was continued with handoff `handoffId` (Continue on Side), if it was. */
export type QuickCompactSource = { open: (id: string) => void; title: (id: string) => string | undefined; link?: (sessionId: string, handoffId: string) => ContinuedLink | undefined };
export const QuickCompactSourceContext = context<QuickCompactSource>("QuickCompactSource");
/** The user's answer to an Assistant `access_request` card of this session (docs/spec.md "Assistant: access"); undefined: no buttons. */
export const AssistantAccessContext = context<(requestId: string, approve: boolean, items?: string[]) => Promise<unknown>>("AssistantAccess");
export const OpenRunContext = context<(id?: string) => void>("OpenRun");
export const AgentLinksContext = context<Ref<{ links: AgentLinks; onOpenSession: (id: string) => void }>>("AgentLinks", constant({ links: { workers: [], closed: [] }, onOpenSession: () => {} }));

// --- artifacts ---
export type ArtifactPreviewLoader = (partId: string) => Promise<unknown>;
export const ArtifactPreviewContext = context<ArtifactPreviewLoader>("ArtifactPreview");
export const ArtifactConnectedContext = context<Ref<boolean>>("ArtifactConnected", constant(true));
export const ArtifactOpenedContext = context<Set<string>>("ArtifactOpened");
export const ArtifactTabContext = context<(partId: string) => void>("ArtifactTab");
export const ArtifactUrlContext = context<Ref<ReadonlyMap<string, string>>>("ArtifactUrl");
