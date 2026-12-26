import type { CreateResult, PromptResult, SessionInfo, SetModelResult } from "@claude-ui/protocol";
import type { connect } from "./client.ts";
import { FIRST_SEND_TIMEOUT_MS, maybeTaken, type FirstSendMarks } from "./first-send.ts";
import type { FirstMessage, StartOptions } from "./new-session.ts";
import { withoutPasteIds } from "./pasted-text.ts";
import { newDraftToken } from "./upload-owner.ts";

type Client = ReturnType<typeof connect>;

/** The first send in progress or failed: the session made (reused by the retry), the `once` key of `first` in `cwd` and whether the daemon may have taken it. */
export type FirstSendState = { current?: SessionInfo; once?: string; cwd?: string; first?: FirstMessage; sent?: boolean; /** The Engine ran the taken message as its own command: nothing echoes it. */ local?: boolean };

/**
 * Creates the session with its first prompt or bash mode command in one request (`session.create.first`). To a reused `created` session
 * (one in `cwd` whose first message failed), or after a daemon that ignored `first`: applies mode and effort, then sends it.
 * Rejects when it was not taken; `created` then keeps the session for the retry.
 * Every request has the first-send timeout. One `once` key per message and folder: a retry after a lost reply is not run twice.
 */
export async function startSession(...args: Parameters<typeof start>): Promise<SessionInfo> {
  const [, created, cwd] = args;
  const kept = created.current?.cwd === cwd;
  try {
    return await start(...args);
  } catch (e) {
    // The daemon restarted: an Engine keeps no session without a turn, so the one of the failed send is gone. Nothing was sent.
    if (!kept || (e as { code?: string }).code !== "unknown_session") throw e;
    created.current = undefined;
    return start(...args);
  }
}

async function start(
  request: Client["request"],
  created: FirstSendState,
  cwd: string,
  { model, mode, effort, draft, engine, agent }: StartOptions,
  first: FirstMessage,
  onInfo: (s: SessionInfo) => void = () => {},
  /** The draft token is spent by session.create: the caller makes a new one at once (later attachments go by session id). */
  onDraftClaimed: () => void = () => {},
  marks?: FirstSendMarks,
): Promise<SessionInfo> {
  const reused = created.current?.cwd === cwd;
  const timeoutMs = FIRST_SEND_TIMEOUT_MS;
  // Not draftToken(): a duplicated browser tab holds the same one, and its other message would count as a repeat.
  // The same message as before (as the user sees it) keeps its key and goes with its exact text.
  const look = (m?: FirstMessage) => JSON.stringify(m, (k, v) => (k === "text" ? withoutPasteIds(v) : v));
  if (created.once && created.cwd === cwd && look(created.first) === look(first)) first = created.first!;
  else Object.assign(created, { once: newDraftToken(), cwd, first });
  const once = created.once!;
  const taken = (local?: boolean) => {
    created.local = local;
    marks?.mark("firstSend.taken");
    created.current = created.once = created.cwd = created.first = created.sent = undefined;
  };
  const sending = async <T>(p: Promise<T>) => {
    try {
      return await p;
    } catch (e) {
      if (maybeTaken(e)) created.sent = true;
      throw e;
    }
  };
  // A session kept for another folder is not this message's: a lost reply must not open it.
  if (!reused) created.current = undefined;
  const made = reused
    ? undefined
    : await sending(request<CreateResult>({ type: "session.create", cwd, model, ...(engine && { engine }), ...(effort !== undefined && { effort }), ...(draft && { draft }), first: { ...first, once, permissionMode: mode, ...(agent && { agent }) } }, { timeoutMs, onSent: () => marks?.mark("firstSend.sent") }));
  let session = made ? made.session : created.current!;
  if (made && draft) onDraftClaimed();
  created.current = session;
  onInfo(session);
  marks?.mark("firstSend.info");
  if (made?.first) {
    if ("error" in made.first) throw Object.assign(new Error(made.first.error.message), { code: made.first.error.code });
    taken(made.first.local);
    return session;
  }
  // Before the first prompt, mode and effort become the query's start options; on failure the prompt is not sent.
  // The model is compared after any create: a repeated create (lost reply) returns the session as it was made.
  for (const msg of [
    model !== undefined && model !== session.model && { type: "session.setModel" as const, sessionId: session.id, model },
    agent && agent !== session.agent && { type: "session.setAgent" as const, sessionId: session.id, agent },
    mode !== session.permissionMode && { type: "session.setPermissionMode" as const, sessionId: session.id, mode },
    effort !== session.effort && { type: "session.setEffort" as const, sessionId: session.id, effort },
  ])
    if (msg) {
      session = created.current = (await request<SetModelResult>(msg, { timeoutMs })).session;
      onInfo(session);
    }
  // A command starts the query too (Session.bash), so mode and effort are set before it as well.
  const r = await sending(
    request<PromptResult | undefined>(
      "command" in first
        ? { type: "session.bash", sessionId: session.id, command: first.command, once }
        : { type: "session.prompt", sessionId: session.id, text: first.text, images: first.images, once },
      { timeoutMs },
    ),
  );
  taken(r?.local);
  return session;
}
