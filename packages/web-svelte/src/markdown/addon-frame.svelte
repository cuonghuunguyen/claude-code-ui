<script lang="ts" module>
  import type { EventMessage } from "@claude-ui/addon-sdk";
  import type { AddonInfo } from "@web/addons.ts";
  export type AddonRole = "pane" | "band" | "command" | "render";
  export type AddonHandle = { post: (msg: EventMessage) => void };
  type Reply = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: { code: import("@claude-ui/addon-sdk").ErrorCode; message: string } };
  /** Host -> frame. The only `"*"` target: an opaque-origin frame has no other one. */
  export const postTo = (frame: HTMLIFrameElement | null | undefined, msg: EventMessage | Reply) => frame?.contentWindow?.postMessage({ v: 1, ...msg }, "*");
  export const frameUrl = (addon: AddonInfo, entry: string) => addon.base + entry.split("/").map(encodeURIComponent).join("/") + (addon.dev && addon.rev !== undefined ? `?v=${addon.rev}` : "");
</script>

<script lang="ts">
  // One sandboxed addon iframe and its bridge (docs/spec.md "Addon host", ADR 0006). The frame has an opaque origin: it is told apart by `event.source`,
  // never by origin, and it never receives the token. Every request passes the capability gate (addons.ts) before the host acts.
  import type { ErrorCode, Requests } from "@claude-ui/addon-sdk";
  import type { Part } from "@claude-ui/protocol";
  import { clampHeight, gate, LOG_LEVELS, type AddonLogLevel } from "@web/addons.ts";
  import { wholeParts, type SessionView } from "@web/store.ts";
  import { AddonApiContext } from "@/lib/context";
  import { colorTheme, dark } from "@/lib/runes/theme.svelte";
  import { untrack } from "svelte";

  const MAX_INSERT = 32 * 1024;
  const MAX_STATUS = 80;
  const MAX_TOAST = 200;
  const MAX_LOG = 500;

  type Props = {
    /** Receives `post`: sends an event to the frame once it has loaded (queued before). */
    handle?: (h: AddonHandle) => void;
    addon: AddonInfo;
    entry: string;
    role: AddonRole;
    view: string;
    sessionId: string;
    session?: SessionView;
    onHeight?: (px: number) => void;
    class?: string;
    style?: string;
    hidden?: boolean;
  };
  let { handle, addon, entry, role, view, sessionId, session, onHeight, class: className, style, hidden }: Props = $props();
  const api = AddonApiContext.get();
  const theme = colorTheme();
  const isDark = dark();
  let frame = $state<HTMLIFrameElement>();
  // The parts the frame has read: session.parts pushes only the ones that are new or changed since.
  let sent: Map<string, Part> | undefined;
  let loaded = false;
  const queue: EventMessage[] = [];
  untrack(() => handle)?.({ post: (msg) => (loaded ? postTo(frame, msg) : void queue.push(msg)) });

  $effect(() => {
    const name = addon.name;
    const approved = addon.approved;
    const sid = sessionId;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame?.contentWindow) return;
      const m = e.data as { v?: unknown; id?: unknown; type?: unknown; text?: unknown; height?: unknown; level?: unknown };
      if (!m || m.v !== 1 || typeof m.id !== "string" || typeof m.type !== "string") return;
      const { id, type } = m;
      const done = (result: unknown = {}) => postTo(frame, { id, ok: true, result });
      const fail = (code: ErrorCode, message: string) => (api.refused(name, type, message), postTo(frame, { id, ok: false, error: { code, message } }));
      const g = gate(type, approved);
      if (!g.ok) return fail(g.code, g.message);
      // A render frame belongs to a message, not to a session: nothing that needs one.
      if (!sid && type !== "ui.ready" && type !== "ui.toast" && type !== "log") return fail("refused", `${type} is not available in this frame`);
      if (type === "ui.ready") {
        if (typeof m.height === "number" && Number.isFinite(m.height)) onHeight?.(clampHeight(m.height));
        return done();
      }
      if (type === "session.read") {
        const parts = session ? wholeParts(session) : [];
        sent = new Map(parts.map((p) => [p.id, p]));
        return done({ parts } satisfies Requests["session.read"]["result"]);
      }
      if (type === "prompt.insert") {
        if (typeof m.text !== "string" || m.text.length > MAX_INSERT) return fail("bad_request", `text must be a string up to ${MAX_INSERT} characters`);
        api.insert(sid, m.text);
        return done();
      }
      if (type === "ui.status") {
        if (m.text !== null && (typeof m.text !== "string" || m.text.length > MAX_STATUS)) return fail("bad_request", `text must be null or a string up to ${MAX_STATUS} characters`);
        api.status(sid, name, m.text);
        return done();
      }
      if (type === "log") {
        const level = (m.level ?? "info") as AddonLogLevel;
        if (!LOG_LEVELS.includes(level) || typeof m.text !== "string" || m.text.length > MAX_LOG) return fail("bad_request", `level must be info, warn or error and text a string up to ${MAX_LOG} characters`);
        api.log(name, level, m.text);
        return done();
      }
      if (typeof m.text !== "string" || m.text.length > MAX_TOAST) return fail("bad_request", `text must be a string up to ${MAX_TOAST} characters`);
      api.toast(name, m.text);
      done();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });

  // New or changed parts, after the frame has read the session once.
  $effect(() => {
    const s = session;
    if (!sent || !s) return;
    const known = sent;
    const changed = wholeParts(s).filter((p) => known.get(p.id) !== p);
    if (!changed.length) return;
    for (const p of changed) known.set(p.id, p);
    postTo(frame, { type: "session.parts", parts: changed });
  });

  $effect(() => void postTo(frame, { type: "theme.changed", theme: theme.current, mode: isDark.current ? "dark" : "light" }));

  function onload() {
    sent = undefined;
    postTo(frame, { type: "init", addon: addon.name, view, role, session: sessionId, theme: theme.current, mode: isDark.current ? "dark" : "light" });
    loaded = true;
    for (const m of queue.splice(0)) postTo(frame, m);
  }
</script>

<!-- A hidden frame is never "near": a command handler must load. -->
<iframe
  bind:this={frame}
  src={frameUrl(addon, entry)}
  sandbox="allow-scripts"
  title={`${addon.name} ${view}`.trim()}
  referrerpolicy="no-referrer"
  loading={role === "command" ? "eager" : "lazy"}
  {onload}
  class={className ?? "min-h-0 w-full flex-1 border-0"}
  {style}
  {hidden}
  data-testid={`addon-frame-${addon.name}-${role}`}
></iframe>
