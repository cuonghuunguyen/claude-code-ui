// Aside (docs/spec.md "Aside"): fork point of a session's transcript for /btw, and its creation.
import { connect } from "node:net";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import type { SessionInfo } from "@claude-ui/protocol";
import type { DaemonContext } from "./daemon-context.ts";
import type { Session } from "./session.ts";
import type { Fail } from "./sessions.ts";

/** Tools removed while an Aside is read-only (until its permission mode changes; stays after Keep as session). */
export const ASIDE_NO_EDIT = ["Edit", "Write", "NotebookEdit"];
/** Removed while the Aside is not kept: an Aside starts no workers (the orchestration MCP server's tools). */
export const ASIDE_NO_WORKERS = ["mcp__orchestration"];

/** Whether session `id` is an Aside that is not kept. */
export const isAside = (opts: { disallowedTools?: (id: string) => string[] | undefined }, id: string) => !!opts.disallowedTools?.(id)?.some((t) => ASIDE_NO_WORKERS.includes(t));

/** `disallowedTools` of a session's CLI by its link (session-settings.ts); undefined: none. */
export const asideDisallowed = (link: { ownerId?: string; readOnly?: true } | undefined) => {
  const list = [...(link?.readOnly ? ASIDE_NO_EDIT : []), ...(link?.ownerId ? ASIDE_NO_WORKERS : [])];
  return list.length ? list : undefined;
};

/**
 * Last main-chain entry the Aside may fork at: an assistant entry with a text block, or a user entry with tool_result blocks,
 * after which every tool_use so far has its result. During a turn the transcript can end on a call without a result; resuming
 * there is rejected by the API. Undefined: nothing to fork (no reply yet).
 */
export function asideForkPoint(chain: SessionMessage[]): string | undefined {
  const open = new Set<string>();
  let at: string | undefined;
  for (const m of chain) {
    if (m.parent_tool_use_id) continue;
    const content = (m.message as { content?: unknown } | undefined)?.content;
    const blocks = (Array.isArray(content) ? content : []) as { type?: string; id?: string; tool_use_id?: string }[];
    if (m.type === "assistant") blocks.forEach((b) => b.type === "tool_use" && b.id && open.add(b.id));
    else blocks.forEach((b) => b.type === "tool_result" && b.tool_use_id && open.delete(b.tool_use_id));
    if (open.size) continue;
    if ((m.type === "assistant" && blocks.some((b) => b.type === "text")) || (m.type === "user" && blocks.some((b) => b.type === "tool_result"))) at = m.uuid;
  }
  return at;
}

/** Whether something listens on a local port. Only ECONNREFUSED means no: a timeout or another error counts as listening (the safe side, nothing is deleted). */
export const portListening = (port: number, host = "127.0.0.1", timeoutMs = 3000) =>
  new Promise<boolean>((resolve) => {
    const sock = connect({ port, host });
    const done = (v: boolean) => (sock.destroy(), resolve(v));
    sock.setTimeout(timeoutMs, () => done(true));
    sock.once("connect", () => done(true));
    sock.once("error", (e: NodeJS.ErrnoException) => done(e.code !== "ECONNREFUSED"));
  });

export type AsideDeps = Pick<DaemonContext, "sessions" | "catalogues" | "settings" | "saveSettings" | "inheritSchedule" | "port">;

/** Forks `owner` into an Aside, saves its link (`extra`: more link fields) and sends `prompt`: the session and the id of the prompt's user_text, or the failure. */
export async function spawnAside(deps: AsideDeps, owner: Session, title: string, prompt: string, extra: { pointOf?: string } = {}): Promise<{ session: SessionInfo; from: string } | Fail> {
  const { sessions, catalogues, settings, saveSettings, inheritSchedule, port } = deps;
  const catalogue = catalogues.ownerOf(owner.id, owner);
  if (!catalogue) return { code: "aside_failed", message: `no engine for session ${owner.id}` };
  let id: string | undefined;
  try {
    const fork = await catalogue.forkForAside(owner, title);
    if ("unavailable" in fork) return { code: "aside_unavailable", message: fork.unavailable };
    id = fork.id;
    const oi = owner.info();
    // Right after the fork, no await between: a list scan reads the link after its transcript scan.
    saveSettings(() => settings.set(id!, { ownerId: owner.id, ...(!fork.mode && { readOnly: true }), port: port(), model: oi.model, permissionMode: fork.mode ?? "default", effort: oi.effort, ...inheritSchedule(owner.id), ...extra }));
    const s = await sessions.find(id);
    if (!s) throw new Error("the fork could not be restored");
    // As sendPrompt does: refused, the fork goes and the text stays with the user.
    await s.ready(prompt, []);
    const from = s.prompt(prompt) ?? "";
    return { session: s.info(), from };
  } catch (e) {
    if (id) {
      const err = await sessions.remove(id, { force: true }).catch(() => undefined);
      if (err?.code === "unknown_session" || !(await sessions.locate(id))) saveSettings(() => settings.delete([id!]));
    }
    return { code: "aside_failed", message: (e as Error).message };
  }
}
