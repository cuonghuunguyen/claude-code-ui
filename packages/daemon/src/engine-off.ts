// What a request about a session does while the session's Engine is turned off (docs/spec.md "Codex engine"): the one place that decides it, asked before
// the handler. A new type with a `sessionId` without a row here is a typecheck error.
import type { ClientMessage } from "@claude-ui/protocol";

/** The types that name a session. */
export type SessionRequest = Extract<ClientMessage, { sessionId?: unknown }>["type"];

/**
 * `allowed`: it reads what this daemon already has, takes back something that waits, or stops something (another daemon on the same config folder can turn the
 * Engine off while a turn runs here). A session that is not loaded still answers `engine_off`.
 * `off`: it asks the Engine, starts work, or changes the session or what is saved of it: `engine_off`, nothing changes.
 */
export const WHILE_OFF: { readonly [T in SessionRequest]: "allowed" | "off" } = {
  "session.subscribe": "allowed",
  "session.unsubscribe": "allowed",
  "session.page": "allowed",
  "session.edits": "allowed",
  "session.artifacts": "allowed",
  "session.media": "allowed",
  "session.read": "allowed",
  "session.shellOutput": "allowed",
  "session.localSettingsFile": "allowed",
  "artifact.preview": "allowed",
  "uploads.export": "allowed",
  "session.agents": "allowed",
  "fs.media": "allowed",
  "media.read": "allowed",
  "session.interrupt": "allowed",
  "session.stopSubagent": "allowed",
  "session.stopShell": "allowed",
  "session.dequeue": "allowed",
  "session.cancelContinue": "allowed",
  "session.clearInterrupted": "allowed",
  "discussion.cancelSend": "allowed",
  // The page in front, not a request about the session.
  "push.focus": "allowed",
  // Sessions of the Assistant.
  "assistant.access": "allowed",
  "assistant.unwatch": "allowed",
  "session.prompt": "off",
  "session.bash": "off",
  "session.enqueue": "off",
  "session.sendQueued": "off",
  "session.handoff": "off",
  "session.continued": "off",
  "session.backgroundShell": "off",
  "session.allowDenied": "off",
  "session.alwaysAllowDenied": "off",
  "fs.upload": "off",
  "session.setModel": "off",
  "session.setPermissionMode": "off",
  "session.setEffort": "off",
  "session.setAgent": "off",
  "session.rename": "off",
  "session.archive": "off",
  "session.delete": "off",
  "session.fork": "off",
  "session.share": "off",
  "session.quickCompact": "off",
  "session.rewindPreview": "off",
  "session.rewind": "off",
  "aside.open": "off",
  "aside.close": "off",
  "aside.keep": "off",
  "back.set": "off",
  "back.done": "off",
  "back.brief": "off",
  "discussion.point": "off",
  "discussion.done": "off",
  "discussion.outcome": "off",
  "discussion.skip": "off",
  "discussion.deletePoint": "off",
  "discussion.end": "off",
  "discussion.cancel": "off",
  "discussion.update": "off",
  "worker.close": "off",
  "worker.remove": "off",
  "worker.keepOpen": "off",
  "peer.tree": "allowed",
  "peer.deliver": "off",
  "memory.list": "off",
  "mcp.list": "off",
  "mcp.toggle": "off",
  "mcp.reconnect": "off",
  "mcp.authenticate": "off",
  "mcp.oauthCallback": "off",
  "mcp.clearAuth": "off",
  "skills.list": "off",
  "skills.setState": "off",
  "plugins.restart": "off",
};

/** Why `msg` is refused: `off` tells why the Engine of a session is off. */
export function offRefusal(msg: ClientMessage, off: (id: string) => { code: string; message: string } | undefined): { code: string; message: string } | undefined {
  const id = (msg as { sessionId?: unknown }).sessionId;
  return typeof id === "string" && Object.hasOwn(WHILE_OFF, msg.type) && WHILE_OFF[msg.type as SessionRequest] === "off" ? off(id) : undefined;
}
