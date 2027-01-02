// The permission gate of an OpenCode session (GH-1526), the same for OpenCode 1 and 2: every pending permission ask, Auto mode's classifier runs and held blocks,
// the order of the replies and the cards. An adapter supplies the wire (how a decision reaches OpenCode, how a denied call shows). Questions are the adapter's.
import type { Part, PermissionMode } from "@claude-ui/protocol";
import type { LabelRecord } from "./auto-mode-log.ts";
import type { Reply } from "./engine.ts";
import { BlockHold, blockMessage, blockReason, type AutoMode, type AutoVerdict } from "./opencode-auto-mode.ts";
import { isDaemonCardTool, showDaemonCard } from "./opencode-shared.ts";
import type { Session, SessionOpts } from "./session.ts";

/** The `cancel` message of a request OpenCode settled itself: no reply is sent. */
export const ANSWERED = "Answered in OpenCode";

export type GateRef = { id: string; /** OpenCode's session that asked (a subagent's or an inline run's own). */ ocSession: string; /** OpenCode's permission name (OpenCode 2: the action). */ permission: string; callId?: string };
/** An ask with its card; `R` = what the adapter's wire needs besides. */
export type GateAsk<R extends GateRef = GateRef> = R & { patterns: string[]; part: Part & { type: "permission_request" } };
export type Denial = NonNullable<Extract<Part, { type: "tool_call" }>["denial"]>;

export interface GateWire<R extends GateRef> {
  /** Posts the decision at once (synchronously: the gate's order is the wire's order). Rejects when OpenCode refused it. */
  send(a: R, decision: "once" | "always" | "reject", message?: string): Promise<unknown>;
  /** Auto mode's note on the call's card. */
  note(a: R, denial: Denial): void;
  /** The call shows as denied: its card and the inline run it belongs to. */
  denied(a: R): void;
}

/** The label of the user's answer on a card auto mode handed over (GH-1205); an answer of Stop, or of OpenCode itself, is none. */
const labelOf = (r: Reply): LabelRecord["reply"] | undefined => (r.kind === "allow" ? (r.decision === "allow_always" ? "always" : "once") : r.kind === "deny" ? "reject" : undefined);

export type PermissionGate<R extends GateRef> = ReturnType<typeof createPermissionGate<R>>;
export function createPermissionGate<R extends GateRef>(o: {
  session: Pick<Session, "id" | "request" | "pendingRequest" | "cancel">;
  opts: SessionOpts;
  auto: Pick<AutoMode, "decide" | "decides" | "stopped" | "blocked" | "label">;
  mode: () => PermissionMode;
  wire: GateWire<R>;
  /** A reply OpenCode refused. */
  notice: (text: string) => void;
}) {
  const { session, auto, wire } = o;
  /** Every ask OpenCode waits for, in the order it came. */
  const asks = new Map<string, R>();
  /** The asks taken before their card is known (`reserve`). */
  const reserved = new Set<string>();
  /** Classifier runs in flight. */
  const runs = new Map<string, AbortController>();
  /** Auto mode's blocks waiting for the other asks of their OpenCode session (GH-1213). */
  const hold = new BlockHold();

  /** Never rejects. `quiet`: a failure is not shown (a reply OpenCode's cascade already settled answers 404). */
  const post = (a: R, decision: "once" | "always" | "reject", message?: string, quiet = false): Promise<void> =>
    wire.send(a, decision, message).then(
      () => undefined,
      (err) => (quiet ? undefined : o.notice(`Could not answer OpenCode: ${(err as Error).message}`)),
    );

  /** Carries out the held blocks of `ocSession` when no other ask of it is pending. */
  const release = (ocSession: string) => void hold.release(ocSession, () => [...asks.values()].some((a) => a.ocSession === ocSession && !hold.has(a.id)));

  /** Answers the ask, then lets the held blocks of its session go when it was the last other ask. */
  function answer(id: string, r: Reply, quiet = false): Promise<void> | undefined {
    const a = asks.get(id);
    if (!a) return;
    asks.delete(id);
    const sent = reply(a, r, quiet);
    release(a.ocSession);
    return sent;
  }
  function reply(a: R, r: Reply, quiet: boolean): Promise<void> | undefined {
    // A held block's reject must not overtake a reply in flight: it would cancel the call that reply answers.
    const tracked = (sent: Promise<void>) => (hold.track(a.ocSession, sent), sent);
    // OpenCode rejects every pending ask of the session with one reject, the held blocks too: their own rejects then answer 404 and say nothing.
    const reject = (message?: string) => {
      const sent = post(a, "reject", message, quiet);
      hold.rejectedBy(a.ocSession);
      return tracked(sent);
    };
    if (r.kind === "allow") return tracked(post(a, r.decision === "allow" ? "once" : "always"));
    if (r.kind === "cancel") return r.message === ANSWERED ? undefined : reject();
    wire.denied(a);
    // With a message OpenCode's turn goes on; without one it ends.
    return reject(r.kind === "deny" || r.kind === "expire" ? r.message : undefined);
  }

  /** The card: the claude-ui tools that ask and worker_start get their own. */
  function showCard(a: GateAsk<R>, title?: string) {
    const { id, part } = a;
    const onReply = (r: Reply) => (auto.label(id, labelOf(r)), answer(id, r));
    const daemonCard = showDaemonCard({
      opts: o.opts,
      id: session.id,
      tool: part.tool,
      input: part.input as Record<string, unknown>,
      pending: () => asks.has(id),
      show: (cardTitle, onAllow, details) => session.request({ part: { ...part, ...(cardTitle !== undefined && { title: cardTitle }), ...(details && { details }) }, onAllow, reply: onReply }),
      allowOnce: () => answer(id, { kind: "allow", decision: "allow" }),
    });
    if (!daemonCard) session.request({ part: { ...part, ...(title !== undefined && { title }) }, reply: onReply });
  }

  /** Asks the classifier; its verdict answers OpenCode, waits (a block), or the card shows (unsure, failed). */
  async function autoDecide(a: GateAsk<R>) {
    const run = new AbortController();
    runs.set(a.id, run);
    const v = await auto.decide({ requestId: a.id, ocSession: a.ocSession, permission: a.permission, patterns: a.patterns, tool: a.part.tool, input: a.part.input }, run.signal);
    if (runs.get(a.id) !== run) return; // settled elsewhere (OpenCode's own app, Stop, a resync)
    runs.delete(a.id);
    // The user left Auto mode while the classifier ran: the card decides.
    if (o.mode() !== "auto") return showCard(a);
    if (v.kind === "allow") return answer(a.id, { kind: "allow", decision: "allow" });
    if (v.kind === "ask") return showCard(a, a.part.title?.startsWith("Background") ? `${a.part.title}. ${v.title}` : v.title);
    hold.hold(a.id, a.ocSession, (first) => carryBlock(a, v, first));
    release(a.ocSession);
  }

  /** A held block's turn. A later block of one release has no reply of its own to wait for: OpenCode's cascade settled it. */
  async function carryBlock(a: GateAsk<R>, v: Extract<AutoVerdict, { kind: "block" }>, first: boolean) {
    if (!asks.has(a.id)) return; // settled elsewhere meanwhile
    if (o.mode() !== "auto") return showCard(a); // the user left Auto mode during the hold
    wire.note(a, { by: "classifier", reason: blockReason(v.category) });
    auto.blocked();
    await answer(a.id, { kind: "deny", message: blockMessage(v.category, v.reason) }, !first);
  }

  /** Forgets an ask that has no card yet (held, reserved or being classified). One whose card is being made stays. */
  function drop(id: string) {
    const a = asks.get(id);
    if (!a) return;
    if (hold.drop(id) || reserved.delete(id)) return void asks.delete(id);
    const run = runs.get(id);
    if (!run) return;
    run.abort();
    runs.delete(id);
    asks.delete(id);
    release(a.ocSession); // a sibling gone: held blocks of its session may go
  }
  /** OpenCode no longer waits for ask `id`: answered in its own app, or by the cascade of another answer. */
  const answered = (id: string) => (session.pendingRequest(id) ? session.cancel(id, ANSWERED) : drop(id));
  /** Held blocks first: a dropped or answered sibling would release them. */
  const dropUnshown = () => {
    for (const id of [...hold.ids(), ...runs.keys()]) drop(id);
  };

  return {
    has: (id: string) => asks.has(id) || !!session.pendingRequest(id),
    /** A new ask: auto mode decides it or its card shows. */
    ask(a: GateAsk<R>) {
      asks.set(a.id, a);
      // worker_start and the claude-ui tools that ask keep their cards in Auto mode (the user's gate, their side effects).
      if (o.mode() === "auto" && !isDaemonCardTool(a.part.tool) && !auto.stopped() && auto.decides(a.permission)) return void autoDecide(a);
      showCard(a);
    },
    /** Takes an ask whose card is not known yet: it counts as pending, Stop rejects it. End it with `expire`, or `unreserve` and `ask`. */
    reserve: (a: R) => void (asks.set(a.id, a), reserved.add(a.id)),
    unreserve: (id: string) => void (reserved.delete(id) && asks.delete(id)),
    /** Rejects a reserved ask; the model reads `message`. */
    expire: (id: string, message: string) => void (reserved.delete(id), answer(id, { kind: "expire", message })),
    /** Rejects an ask that never was pending here (Don't ask, an ask of a stopped turn). */
    refuse: (a: R, message?: string) => void (wire.denied(a), post(a, "reject", message)),
    answered,
    /** A resync: OpenCode lists only `live`; the others were answered elsewhere. */
    settle(live: ReadonlySet<string>) {
      for (const id of hold.ids()) if (!live.has(id)) drop(id);
      for (const id of [...asks.keys()]) if (!live.has(id)) answered(id);
    },
    /** The run of `ocSession` ended: its cards are void. `silent`: OpenCode dropped the asks with it, no reply is sent. */
    endSession(ocSession: string, why: string, silent = false) {
      for (const a of [...asks.values()]) {
        if (a.ocSession !== ocSession || !session.pendingRequest(a.id)) continue;
        if (silent) asks.delete(a.id);
        session.cancel(a.id, why);
      }
    },
    /** Stop: what has no card is dropped (OpenCode's abort settles it); a reserved ask is rejected. The cards are the Session's (`interruptPending`). */
    stop() {
      dropUnshown();
      for (const id of [...reserved]) (reserved.delete(id), answer(id, { kind: "interrupt" }));
    },
    close: dropUnshown,
  };
}
