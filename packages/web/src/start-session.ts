import type { CreateResult, SessionInfo, SetModelResult } from "@claude-ui/protocol";
import type { connect } from "./client.ts";
import { FIRST_SEND_TIMEOUT_MS, maybeTaken, type FirstSendMarks } from "./first-send.ts";
import type { FirstMessage, StartOptions } from "./new-session.ts";
import { draftToken } from "./upload-owner.ts";

type Client = ReturnType<typeof connect>;

/** The first send in progress or failed: the session made (reused by the retry), its `once` key and whether the daemon may have taken the message. */
export type FirstSendState = { current?: SessionInfo; once?: string; sent?: boolean };

/**
 * Creates the session (or reuses `created`: one in `cwd` whose first prompt failed), applies mode and effort, sends the first prompt
 * or runs the first bash mode command. Rejects when it was not taken; `created` then keeps the session for the retry.
 * Every request has the first-send timeout. The prompt or command carries one `once` key per session: a retry after a lost reply is not run twice.
 */
export async function startSession(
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
  let session = reused
    ? created.current!
    : (await request<CreateResult>({ type: "session.create", cwd, model, ...(engine && { engine }), ...(effort !== undefined && { effort }), ...(draft && { draft }) }, { timeoutMs, onSent: () => marks?.mark("firstSend.sent") })).session;
  if (!reused && draft) onDraftClaimed();
  created.current = session;
  onInfo(session);
  marks?.mark("firstSend.info");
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
  const once = (created.once ??= draftToken());
  try {
    await request(
      "command" in first
        ? { type: "session.bash", sessionId: session.id, command: first.command, once }
        : { type: "session.prompt", sessionId: session.id, text: first.text, images: first.images, once },
      { timeoutMs },
    );
  } catch (e) {
    if (maybeTaken(e)) created.sent = true;
    throw e;
  }
  marks?.mark("firstSend.taken");
  created.current = created.once = created.sent = undefined;
  return session;
}
