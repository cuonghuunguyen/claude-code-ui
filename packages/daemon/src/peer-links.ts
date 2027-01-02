// Peer links (docs/spec.md "Peer links", ADR 0024): workers of one worker tree that a coordinator linked send each other Peer
// messages. orchestration.ts owns the tools and the worker lookup; the links, their budget and what waits are here.
import { randomUUID } from "node:crypto";
import { peerMessageText, PEER_LINK, type ClientMessage, type PeerAnswerResult, type PeerDeliverResult, type PeerDelivery, type PeerMessage, type PeerTreeResult, type ServerMessage } from "@claude-ui/protocol";
import { checkLive, STOPPED_CALL } from "./daemon-mcp.ts";
import type { SideCallMessage } from "./side-workers.ts";
import type { Link, PeerLink, PeerMember, SessionSettingsStore } from "./session-settings.ts";
import { MAX_READ } from "./session-text.ts";
import { ToolError } from "./tool-error.ts";

export const PEER_TEXT_MAX = 4000;
export const PEER_WAIT_MS = 600_000;
export const PEER_WAKES = 3;
const LOG_MAX = 100;
/** How long a Side waits for the Hub's answer. */
const HUB_MS = 60_000;

const NO_LINK = "You have no Peer link. Ask your coordinator to link you with that worker (peer_link); until then report to your coordinator.";
export const STOPPED = (to: string) => `${to} was stopped by the user or its coordinator and is not woken. Report to your coordinator.`;
const NO_WAKE = (to: string) => `This link has used its ${PEER_WAKES} wakes, and ${to} is finished. Report to your coordinator: it can renew the link.`;
const OLD_SIDE = (to: string, side: string) => `${to} runs on ${side}, which runs an older Claude UI that cannot pass Peer messages. Update it (Settings > Sides).`;

const NO_ANSWER = (op: string) => `The Hub did not answer. ${op === "send" ? "The message may have arrived: do not send it again." : "Nothing was sent."}`;
/** A worker's text cannot pass for the daemon's own Peer markers. */
const plain = (text: string) => text.replace(/\[(claude-ui peer (?:message|link))\]/g, "($1)");
const AWAY = (to: string, side: string) => `${to} runs on ${side}, which is not connected. Report to your coordinator.`;

/** A worker below a coordinator. `path`: worker names from the coordinator's own worker down to it; `chain`: their session IDs. `nested`: only the Side knows it. */
type Node = { id: string; path: string; chain: string[]; side?: string; nested?: true };
/** `away`: direct workers whose Side does not tell the workers below them. */
type Tree = { nodes: Node[]; away: Node[] };
/** A link that covers a worker: `me` is that worker, `covered` every worker the link covers. */
type Spot = { coordinator: string; link: PeerLink; covered: Node[]; me: Node };
type Entry = { at: number; from: string; to: string; text: string; result: string };
/** One wake of a link. */
type Budget = { spend(): boolean; refund(): void };
/** `hub`: a Hub's message for a worker here (this Side): the link and its wakes are the Hub's. `intro`: goes after the text. */
type Outgoing = { msg: PeerMessage; linkId: string; coordinator: string; entry?: Entry; hub?: true; node: Node; intro?: string };
type PeerRequest = Extract<ServerMessage, { type: "peer.request" }>;
type Asked = { result?: PeerAnswerResult; error?: { code: string; message: string } };
export type SideRelay = {
  /** Ready and new enough. */
  info: (side: string) => { ready: boolean; peerMessages: boolean } | undefined;
  call: <T>(side: string, msg: SideCallMessage) => Promise<T>;
};

/** What peer-links.ts needs of a worker session. */
type Handle = { id: string; info(): { state: string }; live(): boolean; activity(): { progress: number } };

export type PeerDeps<H extends Handle> = {
  links: SessionSettingsStore;
  linkOf: (id: string) => Link | undefined;
  workers: (coordinator: string) => { id: string; name: string; side?: string }[];
  /** A loaded worker by its coordinator and name, with the checks of the worker tools. */
  worker: (coordinator: string, name: string) => Promise<H>;
  promptTo: (s: H, text: string, signal?: AbortSignal) => Promise<string | undefined>;
  armNoStart: (s: H, progress: number) => void;
  /** Workers between a cap check and their prompt. */
  starting: Set<string>;
  /** Why no new CLI may start for a worker of `coordinator` now; undefined when one may. */
  placeHit: (coordinator: string) => string | undefined;
  sideLabel: (side: string) => string;
  /** The Sides of this Hub; absent on a daemon without Sides. */
  remote?: SideRelay;
  waitMs?: number;
  hubMs?: number;
};

const busy = (s: Handle) => ["running", "needs_input"].includes(s.info().state);

export function createPeerLinks<H extends Handle>(deps: PeerDeps<H>) {
  const waitMs = deps.waitMs ?? PEER_WAIT_MS;
  /** As a Side: the connections of Hubs that take requests, and the requests that wait for an answer. */
  const hubs = new Set<(m: ServerMessage) => void>();
  const asked = new Map<string, { hub: (m: ServerMessage) => void; answer: (a: Asked) => void }>();
  /** `${waiter}\0${peer}` of a peer_send with waitForReply. */
  const waits = new Map<string, (r: { text: string } | Error) => void>();
  /** Accepted messages that wait for a free place, per receiver. */
  const parked = new Map<string, Outgoing[]>();
  /** Per link ID; in memory only. */
  const log = new Map<string, Entry[]>();
  /** Per receiver: the prompt of a Wake that is on its way, so a second message comes after it. */
  const waking = new Map<string, Promise<unknown>>();
  const flushing = new Set<string>();
  /** A failed save keeps the change in memory (session-settings.ts): log it, go on. */
  const save = (coordinator: string, fn: (stored: PeerLink[]) => PeerLink[]) => {
    try {
      deps.links.peerLinks(coordinator, fn);
    } catch (e) {
      console.error("orchestration: saving a Peer link failed:", e);
    }
  };
  const stored = (coordinator: string) => deps.linkOf(coordinator)?.peerLinks ?? [];
  const change = (coordinator: string, linkId: string, fn: (l: PeerLink) => PeerLink) => save(coordinator, (ls) => ls.map((l) => (l.id === linkId ? fn(l) : l)));

  /** Every worker below `c` that this daemon knows, any depth. */
  const localBelow = (c: string): Node[] => {
    const out: Node[] = [];
    const walk = (from: string, path: string, chain: string[]) => {
      if (chain.length >= 20) return;
      for (const w of deps.workers(from)) {
        const n: Node = { id: w.id, path: path ? `${path}/${w.name}` : w.name, chain: [...chain, w.id], ...(w.side && { side: w.side }) };
        out.push(n);
        walk(n.id, n.path, n.chain);
      }
    };
    walk(c, "", []);
    return out;
  };

  /** The workers below `c`, those below its workers on a Side included (the Side tells them). */
  const below = async (c: string): Promise<Tree> => {
    const nodes = localBelow(c);
    const away: Node[] = [];
    await Promise.all(
      nodes
        .filter((n) => n.side)
        .map(async (n) => {
          const info = deps.remote?.info(n.side!);
          if (!info?.ready || !info.peerMessages) return void away.push(n);
          try {
            const r = await deps.remote!.call<PeerTreeResult>(n.side!, { type: "peer.tree", sessionId: n.id });
            for (const w of r.workers) nodes.push({ id: w.id, path: `${n.path}/${w.path}`, chain: [...n.chain, ...w.chain], side: n.side, nested: true });
          } catch {
            away.push(n);
          }
        }),
    );
    return { nodes, away };
  };

  /**
   * The links of `coordinator` that still have two members; a member that is no worker below it any more goes. A worker below one on a Side
   * stays while that Side does not answer, and follows its path when a /clear there gave it another ID.
   */
  const live = async (coordinator: string): Promise<{ links: PeerLink[]; tree: Tree }> => {
    if (!stored(coordinator).length) return { links: [], tree: { nodes: localBelow(coordinator), away: [] } };
    const tree = await below(coordinator);
    const ids = new Set(tree.nodes.map((n) => n.id));
    const now = (m: PeerMember): PeerMember | undefined => {
      if (ids.has(m.id)) return m;
      const same = tree.nodes.find((n) => n.nested && n.path === m.path);
      if (same) return { ...m, id: same.id };
      return tree.away.some((a) => m.path.startsWith(`${a.path}/`)) ? m : undefined;
    };
    const all = stored(coordinator);
    if (all.some((l) => l.members.some((m) => now(m) !== m))) {
      save(coordinator, (ls) => ls.map((l) => ({ ...l, members: l.members.flatMap((m) => now(m) ?? []) })).filter((l) => l.members.length >= 2));
      for (const l of all) if (!stored(coordinator).some((k) => k.id === l.id)) log.delete(l.id);
    }
    return { links: stored(coordinator), tree };
  };

  const spot = (coordinator: string, link: PeerLink, nodes: Node[], from: string): Spot | undefined => {
    const ids = new Set(link.members.map((m) => m.id));
    const covered = nodes.filter((n) => n.chain.some((id) => ids.has(id)));
    const me = covered.find((n) => n.id === from);
    return me && { coordinator, link, covered, me };
  };
  /** The coordinators above `anchor`, the nearest first. */
  const above = (anchor: string) => {
    const out: string[] = [];
    for (let c = deps.linkOf(anchor)?.coordinatorId; c && out.length < 20; c = deps.linkOf(c)?.coordinatorId) out.push(c);
    return out;
  };

  /** The links that cover `from`, the nearest coordinator above `anchor` first. */
  const reach = async (from: string, anchor = from) => {
    const spots: Spot[] = [];
    const away: Node[] = [];
    for (const c of above(anchor)) {
      const { links, tree } = await live(c);
      if (!links.length) continue;
      away.push(...tree.away);
      spots.push(...links.flatMap((l) => spot(c, l, tree.nodes, from) ?? []));
    }
    return { spots, away };
  };

  /** `to` (a path or a session ID) among the spots: at the nearest coordinator that has it, a link with a Wake left first. */
  const find = (spots: Spot[], from: string, to: string): { spot: Spot; node: Node } | undefined => {
    const hits = spots.flatMap((spot) => spot.covered.filter((n) => n.id !== from && (n.path === to || n.id === to)).map((node) => ({ spot, node })));
    const near = hits.filter((h) => h.spot.coordinator === hits[0]!.spot.coordinator);
    return near.find((h) => h.spot.link.wakes < PEER_WAKES) ?? near[0];
  };

  /** The name `receiver` writes to `target` with: its path, or its session ID when the path means another session to `receiver`. */
  const address = (receiver: string, target: string, path: string) => {
    const known = above(receiver).flatMap((c) => stored(c).flatMap((l) => spot(c, l, localBelow(c), receiver) ?? []));
    const hit = find(known, receiver, path);
    return !hit || hit.node.id === target ? path : target;
  };

  const intro = (member: PeerMember, link: PeerLink) =>
    `${PEER_LINK} Your coordinator linked you with other workers. Topic: ${link.topic}\n` +
    "Write to them with peer_send. They read the text at once; keep it short, put long content in a file and send the path.\n" +
    link.members
      .filter((m) => m.id !== member.id)
      .map((m) => `- ${address(member.id, m.id, m.path)}: ${m.task}. Write to it when: ${m.when}.`)
      .join("\n") +
    "\nYour own workers can use the link too: tell them these names. A worker below another one is <name>/<its name>.";

  /** Links of which member `id` has not been told. */
  const untold = (id: string) => {
    const out: { coordinator: string; link: PeerLink; member: PeerMember }[] = [];
    // A member can be below a worker of the link's coordinator.
    for (const cur of above(id))
      for (const link of stored(cur)) {
        const member = link.members.find((m) => m.id === id && !m.told);
        if (member) out.push({ coordinator: cur, link, member });
      }
    return out;
  };
  const markTold = (coordinator: string, linkId: string, id: string) => change(coordinator, linkId, (l) => ({ ...l, members: l.members.map((m) => (m.id === id ? { ...m, told: true } : m)) }));

  /** A Stop can take an intro back before the model read it: it goes with the next prompt again. */
  const untell = (id: string) => {
    for (const [c, e] of deps.links.entries())
      if (e.peerLinks?.some((l) => l.members.some((m) => m.id === id && m.told))) save(c, (ls) => ls.map((l) => ({ ...l, members: l.members.map(({ told, ...m }) => (told && m.id !== id ? { ...m, told } : m)) })));
  };

  /** `text` with the intro of every link `id` was not told of; `told` after the worker took the prompt. A slash command stays as it is. */
  const withIntro = (id: string, text: string): { text: string; told: () => void } => {
    const pending = text.trimStart().startsWith("/") ? [] : untold(id);
    return {
      text: [text, ...pending.map((p) => intro(p.member, p.link))].join("\n\n"),
      told: () => pending.forEach((p) => markTold(p.coordinator, p.link.id, id)),
    };
  };

  const prompt = async (s: H, text: string, signal?: AbortSignal) => {
    const out = withIntro(s.id, text);
    const err = await deps.promptTo(s, out.text, signal);
    if (!err) out.told();
    return err;
  };

  /** The Side of worker `node`, when it can take a Peer message. */
  const relay = (node: Node, to: string) => {
    const info = deps.remote?.info(node.side!);
    if (!info?.ready) throw new ToolError(AWAY(to, deps.sideLabel(node.side!)));
    if (!info.peerMessages) throw new ToolError(OLD_SIDE(to, deps.sideLabel(node.side!)));
    return deps.remote!;
  };

  /** Steers the intro into members that run now; the others get it with their next prompt. */
  async function tell(coordinator: string, linkId: string) {
    const link = stored(coordinator).find((l) => l.id === linkId);
    if (!link) return;
    const { tree } = await live(coordinator);
    for (const m of link.members) {
      if (m.told) continue;
      const node = tree.nodes.find((n) => n.id === m.id);
      // Its Side decides whether it runs: a link alone starts no turn.
      if (node?.side) {
        try {
          const r = await relay(node, m.path).call<PeerDeliverResult>(node.side!, { type: "peer.deliver", sessionId: m.id, from: coordinator, name: "coordinator", wake: false, intro: intro(m, link) });
          if (r.delivered !== "idle") markTold(coordinator, linkId, m.id);
        } catch (e) {
          console.warn(`orchestration: Peer intro for ${m.path} not sent: ${(e as Error).message}`);
        }
        continue;
      }
      const l = deps.linkOf(m.id);
      if (!l?.coordinatorId || !l.name) continue;
      try {
        const s = await deps.worker(l.coordinatorId, l.name);
        const link = stored(coordinator).find((x) => x.id === linkId);
        const member = link?.members.find((x) => x.id === m.id && !x.told);
        if (!link || !member || !busy(s)) continue;
        if (!(await deps.promptTo(s, intro(member, link)))) markTold(coordinator, linkId, m.id);
      } catch (e) {
        if (!(e instanceof ToolError)) throw e;
      }
    }
  }

  /** Passes `o` to the Side of its receiver, which decides how it gets in. `wake`: one of the link's may be used. */
  const pass = (o: Outgoing, to: string, wake: boolean) =>
    relay(o.node, to)
      .call<PeerDeliverResult>(o.node.side!, { type: "peer.deliver", sessionId: o.node.id, from: o.msg.from, name: o.msg.name, text: o.msg.text, ...(o.msg.waits && { waits: true }), wake, ...(o.intro && { intro: o.intro }) })
      .then((r) => r.delivered)
      .catch((e: Error & { code?: string }) => {
        throw new ToolError(e.code === "peer_stopped" ? STOPPED(to) : e.code === "peer_no_wake" ? NO_WAKE(to) : e instanceof ToolError ? e.message : `Not sent to ${to}: ${e.message}`);
      });

  /** receive for a worker on a Side of this Hub. */
  async function receiveThere(o: Outgoing, to: string, budget: Budget, signal?: AbortSignal): Promise<PeerDelivery> {
    const { node } = o;
    relay(node, to);
    const l = node.nested ? undefined : deps.linkOf(node.id);
    // Loads it: a worker of the Hub's own that cannot be opened is refused as by the worker tools.
    const s = l ? await deps.worker(l.coordinatorId!, l.name!) : undefined;
    const member = stored(o.coordinator).find((x) => x.id === o.linkId)?.members.find((m) => m.id === node.id && !m.told);
    const link = stored(o.coordinator).find((x) => x.id === o.linkId);
    if (member && link) o.intro = intro(member, link);
    checkLive(signal);
    // The Hub counts the CLIs of its own tree; the Side counts the workers below its workers.
    const held = !!s && !s.live() && !deps.starting.has(s.id);
    if (held && parked.has(node.id)) {
      parked.get(node.id)!.push(o);
      return "waiting";
    }
    const spent = budget.spend();
    if (held && spent && deps.placeHit(l!.coordinatorId!)) {
      parked.set(node.id, [o]);
      return "waiting";
    }
    if (s) deps.starting.add(s.id);
    const before = s?.activity().progress ?? 0;
    let delivered: PeerDelivery | undefined;
    try {
      delivered = await pass(o, to, spent);
    } finally {
      if (s) deps.starting.delete(s.id);
      if (spent && delivered !== "wake" && delivered !== "waiting") budget.refund();
    }
    if (s && delivered === "wake") deps.armNoStart(s, before);
    if (member) markTold(o.coordinator, o.linkId, node.id);
    return delivered;
  }

  /** Puts the message of `o` into the turn of its receiver or wakes it. `to`: the name the sender used. */
  async function receive(o: Outgoing, to: string, budget: Budget, signal?: AbortSignal): Promise<PeerDelivery> {
    const { node, msg } = o;
    const key = `${node.id}\0${msg.from}`;
    const waiter = waits.get(key);
    if (waiter) {
      checkLive(signal);
      waits.delete(key);
      waiter({ text: msg.text });
      return "reply";
    }
    if (node.side) return receiveThere(o, to, budget, signal);
    const l = deps.linkOf(node.id)!;
    const s = await deps.worker(l.coordinatorId!, l.name!);
    await waking.get(node.id);
    checkLive(signal);
    // Before the cap and the wakes are looked at; the prompt asks again (orchestration.ts refusesPeerText).
    if (deps.linkOf(s.id)?.stopped) throw new ToolError(STOPPED(to), "peer_stopped");
    // No await from here to the mark: a parallel message sees this one.
    if (busy(s) || deps.starting.has(s.id)) {
      const err = await prompt(s, textOf(o, false), signal);
      if (err) throw new ToolError(`Not sent to ${to}: ${err}`);
      return "running turn";
    }
    const queued = parked.get(s.id);
    if (queued) {
      queued.push(o);
      return "waiting";
    }
    if (!budget.spend()) throw new ToolError(NO_WAKE(to), "peer_no_wake");
    // A Hub's worker here: the Hub checked its cap.
    if (!s.live() && !deps.linkOf(s.id)?.remote && deps.placeHit(l.coordinatorId!)) {
      parked.set(s.id, [o]);
      return "waiting";
    }
    const err = await wakeUp(s, o, signal).catch((e: Error) => {
      budget.refund();
      throw e;
    });
    if (err) {
      budget.refund();
      throw new ToolError(`Not sent to ${to}: ${err}`);
    }
    return "wake";
  }

  const textOf = (o: Outgoing, wake: boolean) => [peerMessageText({ ...o.msg, wake }), ...(o.intro ? [o.intro] : [])].join("\n\n");

  /** The first prompt of a Wake; the worker counts toward the caps from here. */
  async function wakeUp(s: H, o: Outgoing, signal?: AbortSignal): Promise<string | undefined> {
    deps.starting.add(s.id);
    const before = s.activity().progress;
    const sent = prompt(s, textOf(o, true), signal);
    const settled = sent.catch(() => {});
    waking.set(s.id, settled);
    try {
      const err = await sent;
      if (!err) deps.armNoStart(s, before);
      return err;
    } finally {
      deps.starting.delete(s.id);
      if (waking.get(s.id) === settled) waking.delete(s.id);
    }
  }

  const budgetOf = (coordinator: string, linkId: string): Budget => ({
    spend() {
      let ok = false;
      change(coordinator, linkId, (l) => {
        ok = l.wakes < PEER_WAKES;
        return ok ? { ...l, wakes: l.wakes + 1 } : l;
      });
      return ok;
    },
    refund: () => change(coordinator, linkId, (l) => ({ ...l, wakes: Math.max(0, l.wakes - 1) })),
  });

  const record = (linkId: string, entry: Entry) => {
    const list = log.get(linkId) ?? [];
    list.push(entry);
    if (list.length > LOG_MAX) list.shift();
    log.set(linkId, list);
  };

  /** The receiver of `to` among the links that cover `from`, or why there is none. */
  function pick(spots: Spot[], away: Node[], from: string, to: string) {
    if (!spots.length) throw new ToolError(NO_LINK);
    const hit = find(spots, from, to);
    if (hit) return hit;
    if (spots.some((s) => s.me.path === to) || to === from) throw new ToolError(`${to} is you.`);
    const peers = new Set(spots.flatMap((s) => s.covered.filter((n) => n.id !== from).map((n) => n.path)));
    const missing = [...new Set(away.map((a) => deps.sideLabel(a.side!)))].map((s) => ` ${s} is not connected: its workers are missing here.`).join("");
    throw new ToolError(`No Peer ${to}. Your Peers: ${[...peers].join(", ")}.${missing}`);
  }

  /** Delivers over the link of `hit` and logs it. */
  async function dispatch(hit: { spot: Spot; node: Node }, from: string, a: { to: string; text: string; waits: boolean }, signal?: AbortSignal) {
    const { spot, node } = hit;
    const msg: PeerMessage = { from, name: address(node.id, from, spot.me.path), wake: false, waits: a.waits, text: plain(a.text) };
    const entry: Entry = { at: Date.now(), from: spot.me.path, to: node.path, text: a.text, result: "" };
    const delivered = await receive({ msg, node, linkId: spot.link.id, coordinator: spot.coordinator, entry }, a.to, budgetOf(spot.coordinator, spot.link.id), signal);
    entry.result = delivered;
    record(spot.link.id, entry);
    const full = () => deps.placeHit(deps.linkOf(node.id)?.coordinatorId ?? spot.coordinator);
    return { sessionId: node.id, delivered, ...(delivered === "waiting" && { note: `${full() ?? "A message waits already."} The message is sent when a worker ends. Do not send it again.` }) };
  }

  /** Registers the wait of `from` for the next message of `peer`, before its own message goes out. */
  function expect(from: string, peer: string, to: string) {
    const key = `${from}\0${peer}`;
    if (waits.has(key)) throw new ToolError(`You already wait for a reply of ${to}.`);
    let answered: string | undefined;
    const reply = new Promise<{ text: string } | Error>((resolve) =>
      waits.set(key, (r) => {
        if (!(r instanceof Error)) answered = r.text;
        resolve(r);
      }),
    );
    return {
      cancel: () => void waits.delete(key),
      answered: () => answered,
      async wait(signal?: AbortSignal): Promise<{ reply: string } | { timedOut: true }> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let abort = () => {};
        const r = await Promise.race([
          reply,
          new Promise<"timeout" | "stopped">((resolve) => {
            timer = setTimeout(() => resolve("timeout"), waitMs);
            abort = () => resolve("stopped");
            signal?.addEventListener("abort", abort, { once: true });
            if (signal?.aborted) abort();
          }),
        ]);
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        waits.delete(key);
        if (r === "stopped") throw new ToolError(STOPPED_CALL);
        if (r === "timeout") return { timedOut: true };
        if (r instanceof Error) throw r;
        return { reply: r.text };
      },
    };
  }

  /** Sends through `go`, and waits for the reply of `peer` when asked to. */
  async function exchange<T extends object>(from: string, peer: string, to: string, waitForReply: boolean | undefined, signal: AbortSignal | undefined, go: () => Promise<T>) {
    const waiter = waitForReply ? expect(from, peer, to) : undefined;
    let sent: T;
    try {
      sent = await go();
    } catch (e) {
      waiter?.cancel();
      // The reply is here already: it must not be lost with the error.
      const reply = waiter?.answered();
      if (reply !== undefined) return { to, sessionId: peer, reply, note: (e as Error).message };
      throw e;
    }
    return { to, ...sent, ...(waiter && (await waiter.wait(signal))) };
  }

  /** The Hub's worker that `id` is or is below, on a Side. */
  const topRemote = (id: string) => [id, ...above(id)].find((x) => deps.linkOf(x)?.remote);

  /** As a Side: puts `req` to every Hub connection; the Hub whose worker it is answers. */
  function askHub(req: Omit<PeerRequest, "type" | "id">, signal?: AbortSignal): Promise<PeerAnswerResult> {
    // One ID per Hub: an answer, or a disconnect, counts for that Hub only.
    const ids = new Map([...hubs].map((hub) => [randomUUID() as string, hub]));
    return new Promise((resolve, reject) => {
      let left = ids.size;
      let error: string | undefined;
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        for (const id of ids.keys()) asked.delete(id);
      };
      const fail = (message: string) => (done(), reject(new ToolError(message)));
      const abort = () => fail(STOPPED_CALL);
      const timer = setTimeout(() => fail(error ?? NO_ANSWER(req.op)), deps.hubMs ?? HUB_MS);
      signal?.addEventListener("abort", abort, { once: true });
      const answer = (id: string) => (a: Asked) => {
        asked.delete(id);
        if (a.result) return done(), resolve(a.result);
        if (a.error && a.error.code !== "not_mine") error = a.error.code === "gone" ? NO_ANSWER(req.op) : a.error.message;
        if (--left <= 0) fail(error ?? NO_LINK);
      };
      for (const [id, hub] of ids) asked.set(id, { hub, answer: answer(id) });
      for (const [id, hub] of ids) hub({ type: "peer.request", id, ...req });
    });
  }

  async function send(from: string, a: { to: string; text: string; waitForReply?: boolean }, signal?: AbortSignal) {
    const { spots, away } = await reach(from);
    const via = topRemote(from);
    // A link of the Hub: this Side only relays.
    if (via && !find(spots, from, a.to)) {
      if (!hubs.size) throw new ToolError(spots.length ? "The Hub is not connected." : NO_LINK);
      const req = { via, from, to: a.to, text: a.text, ...(a.waitForReply && { waits: true }) };
      // The waiter needs the session ID before the message goes: two workers that wait for each other would miss one that comes first.
      const peer = a.waitForReply ? (await askHub({ ...req, op: "resolve" }, signal)).sessionId : "";
      checkLive(signal);
      return exchange(from, peer, a.to, a.waitForReply, signal, () => askHub({ ...req, op: "send" }, signal));
    }
    const hit = pick(spots, away, from, a.to);
    return exchange(from, hit.node.id, a.to, a.waitForReply, signal, () => dispatch(hit, from, { to: a.to, text: a.text, waits: !!a.waitForReply }, signal));
  }

  const forgetStopped = (id: string) => {
    untell(id);
    dropParked(id, STOPPED(deps.linkOf(id)?.name ?? id));
  };
  /** A Stop of worker `id`: what waits for it is dropped, and it is told its Peers again; also by the Hubs whose links cover it. */
  function stopped(id: string) {
    forgetStopped(id);
    const via = topRemote(id);
    if (via) for (const hub of hubs) hub({ type: "peer.request", id: randomUUID(), op: "stopped", via, from: id, to: "" });
  }

  /** As a Hub: a Peer message, or the Stop, of a worker on `side`. Every path of a message answers. */
  async function fromSide(side: string, m: PeerRequest) {
    const answer = async (a: Asked) => {
      await deps.remote?.call(side, { type: "peer.answer", id: m.id, ...a }).catch((e: Error) => console.warn(`orchestration: Peer answer to ${deps.sideLabel(side)} not sent: ${e.message}`));
    };
    try {
      const ours = deps.linkOf(m.via)?.side === side;
      if (m.op === "stopped") {
        if (ours && (m.from === m.via || (await reach(m.from, m.via)).spots.some((s) => s.me.side === side && s.me.chain.includes(m.via)))) forgetStopped(m.from);
        return;
      }
      if (!ours) return await answer({ error: { code: "not_mine", message: "not a worker of this Hub" } });
      const { spots, away } = await reach(m.from, m.via);
      // Only workers at or below the one it came through: a Side speaks for its own workers only.
      const hit = pick(spots.filter((s) => s.me.side === side && s.me.chain.includes(m.via)), away, m.from, m.to);
      if (m.op === "resolve") return await answer({ result: { sessionId: hit.node.id } });
      if (typeof m.text !== "string" || !m.text || m.text.length > PEER_TEXT_MAX) throw new ToolError("bad Peer message");
      await answer({ result: await dispatch(hit, m.from, { to: m.to, text: m.text, waits: !!m.waits }) });
    } catch (e) {
      if (!(e instanceof ToolError)) console.error("orchestration: Peer message of a Side failed:", e);
      await answer({ error: { code: "peer_failed", message: (e as Error).message } });
    }
  }

  /** As a Side: the Hub's `peer.deliver`. */
  async function fromHub(m: Extract<ClientMessage, { type: "peer.deliver" }>): Promise<PeerDeliverResult | { code: string; message: string }> {
    const l = deps.linkOf(m.sessionId);
    if (!l?.coordinatorId || !l.name) return { code: "unknown_session", message: "not a worker here" };
    try {
      if (m.text === undefined) {
        const s = await deps.worker(l.coordinatorId, l.name);
        if (!busy(s) || !m.intro) return { delivered: "idle" };
        const err = await deps.promptTo(s, m.intro);
        return err ? { code: "peer_failed", message: err } : { delivered: "running turn" };
      }
      const o: Outgoing = { msg: { from: m.from, name: m.name, wake: false, waits: !!m.waits, text: m.text }, node: { id: m.sessionId, path: l.name, chain: [m.sessionId] }, linkId: "", coordinator: l.coordinatorId, hub: true, ...(m.intro && { intro: m.intro }) };
      return { delivered: await receive(o, l.name, { spend: () => m.wake, refund: () => {} }) };
    } catch (e) {
      const code = e instanceof ToolError && e.code.startsWith("peer_") ? e.code : "peer_failed";
      return { code, message: (e as Error).message };
    }
  }

  /** A message that waited is not sent after all: the log and a sender that waits learn it. */
  const drop = (receiver: string, o: Outgoing, why: string) => {
    if (o.entry) o.entry.result = `dropped: ${why}`;
    const key = `${o.msg.from}\0${receiver}`;
    const waiter = waits.get(key);
    waits.delete(key);
    waiter?.(new ToolError(`Not sent to ${o.entry?.to ?? receiver}: ${why}`));
  };

  // A Hub's message: the Hub counts.
  const budgetFor = (o: Outgoing): Budget => (o.hub ? { spend: () => true, refund: () => {} } : budgetOf(o.coordinator, o.linkId));
  /** Nothing waits for `id` any more; the first message paid a Wake when it was parked. */
  const dropParked = (id: string, why: string) => {
    const list = parked.get(id);
    if (!list) return;
    parked.delete(id);
    budgetFor(list[0]!).refund();
    for (const o of list) drop(id, o, why);
  };

  /** Sends what waits for one receiver, each message through all checks again. Nothing changes while the caps are still full. */
  async function flushOne(id: string) {
    const head = parked.get(id)?.[0];
    if (!head) return;
    let paid: Outgoing | undefined = head;
    const refund = () => {
      if (paid) budgetFor(paid).refund();
      paid = undefined;
    };
    const gone = (why: string) => dropParked(id, why);
    const l = deps.linkOf(id);
    if (!l?.coordinatorId || !l.name) return gone("the Peer link ended");
    let s: H;
    try {
      s = await deps.worker(l.coordinatorId, l.name);
    } catch (e) {
      return gone((e as Error).message);
    }
    const { spots } = await reach(id);
    if (!parked.has(id)) return;
    const there = !!head.node.side;
    const running = busy(s) || deps.starting.has(id);
    if (!running && !s.live() && !l.remote && deps.placeHit(l.coordinatorId)) return;
    const list = parked.get(id)!;
    parked.delete(id);
    if (running) refund();
    let woke = running;
    for (const o of list) {
      // A Hub's message: the Hub judged its link.
      if (!o.hub && !spots.some((x) => x.link.id === o.linkId && x.covered.some((n) => n.id === o.msg.from))) {
        if (paid === o) refund();
        drop(id, o, "the Peer link ended");
        continue;
      }
      // The first message that gets through is the Wake.
      const wake = !woke;
      if (wake && paid !== o) {
        refund();
        if (!budgetFor(o).spend()) {
          drop(id, o, NO_WAKE(l.name));
          continue;
        }
        paid = o;
      }
      let delivered: PeerDelivery = wake ? "wake" : "running turn";
      let err: string | undefined;
      const before = s.activity().progress;
      try {
        if (there) delivered = await pass(o, l.name, wake);
        else err = await (wake ? wakeUp(s, o) : prompt(s, textOf(o, false)));
      } catch (e) {
        err = (e as Error).message;
      }
      if (err) {
        if (wake) refund();
        drop(id, o, err);
        continue;
      }
      if (wake) {
        woke = true;
        if (delivered !== "wake") refund();
        else if (there) deps.armNoStart(s, before);
      }
      if (o.entry) o.entry.result = delivered;
    }
  }

  async function flush(id?: string) {
    await Promise.resolve();
    for (const receiver of id ? [id] : [...parked.keys()]) {
      if (flushing.has(receiver)) continue;
      flushing.add(receiver);
      await flushOne(receiver)
        .catch((e) => console.error(`orchestration: Peer messages for ${receiver} not sent:`, e))
        .finally(() => flushing.delete(receiver));
    }
  }

  const unknownLink = (coordinator: string, id: string) => {
    const ids = stored(coordinator).map((l) => `${l.id} (${l.topic})`);
    return new ToolError(`No Peer link ${id}. ${ids.length ? `Your links: ${ids.join(", ")}.` : "You have no Peer link."}`);
  };

  /** worker_start `peers`: the named link and workers exist. */
  async function check(coordinator: string, linkId: string | undefined, names: string[]) {
    if (linkId !== undefined && !(await live(coordinator)).links.some((l) => l.id === linkId)) throw unknownLink(coordinator, linkId);
    const tree = await below(coordinator);
    for (const n of names) member(tree, n);
  }

  const member = ({ nodes, away }: Tree, name: string): Node => {
    const node = nodes.find((n) => n.path === name);
    if (node?.side) relay(node, name);
    if (node) return node;
    const side = away.find((a) => name.startsWith(`${a.path}/`))?.side;
    if (side) relay({ id: "", path: name, chain: [], side }, name);
    throw new ToolError(`No worker ${name}. Your workers: ${nodes.map((n) => n.path).join(", ") || "none"}.`);
  };

  /** peer_link: a new link, or a renewal (wakes back to 0) with workers added or changed. Throws before anything is changed. */
  async function link(coordinator: string, a: { link?: string; topic?: string; workers?: { name: string; task: string; when: string }[] }, o: { keepWakes?: boolean } = {}) {
    const current = await live(coordinator);
    const tree = await below(coordinator);
    const given = (a.workers ?? []).map((w) => {
      const node = member(tree, w.name);
      return { id: node.id, path: node.path, task: w.task, when: w.when } satisfies PeerMember;
    });
    const old = a.link === undefined ? undefined : current.links.find((l) => l.id === a.link);
    if (a.link !== undefined && !old) throw unknownLink(coordinator, a.link);
    const members = new Map((old?.members ?? []).map((m) => [m.id, m]));
    for (const m of given) members.set(m.id, m);
    if (!old && (!a.topic || members.size < 2)) throw new ToolError("A new Peer link needs a topic and at least 2 different workers.");
    // Whoever is on it hears of a changed topic or member again.
    const changed = given.length > 0 || a.topic !== undefined;
    const next: PeerLink = {
      id: old?.id ?? `peer-${randomUUID().slice(0, 8)}`,
      topic: a.topic ?? old!.topic,
      members: [...members.values()].map((m) => (changed ? { id: m.id, path: m.path, task: m.task, when: m.when } : m)),
      wakes: o.keepWakes ? (old?.wakes ?? 0) : 0,
      at: old?.at ?? Date.now(),
    };
    deps.links.peerLinks(coordinator, (ls) => (old ? ls.map((l) => (l.id === next.id ? next : l)) : [...ls, next]));
    return next.id;
  }

  const row = (coordinator: string, id: string) => {
    const l = stored(coordinator).find((x) => x.id === id)!;
    return { link: l.id, topic: l.topic, wakesLeft: PEER_WAKES - l.wakes, peers: l.members.map((m) => ({ name: m.path, told: !!m.told })) };
  };

  async function unlink(coordinator: string, id: string) {
    if (!(await live(coordinator)).links.some((l) => l.id === id)) throw unknownLink(coordinator, id);
    deps.links.peerLinks(coordinator, (ls) => ls.filter((l) => l.id !== id));
    log.delete(id);
    return { link: id, ended: true };
  }

  async function list(coordinator: string, a: { link?: string; lastN?: number }) {
    const all = (await live(coordinator)).links;
    if (a.link !== undefined && !all.some((l) => l.id === a.link)) throw unknownLink(coordinator, a.link);
    const waiting = (id: string) => [...parked.values()].flat().filter((o) => o.linkId === id).length;
    return {
      links: all
        .filter((l) => a.link === undefined || l.id === a.link)
        .map((l) => {
          const entries = log.get(l.id) ?? [];
          const head = { link: l.id, topic: l.topic, peers: l.members.map((m) => ({ name: m.path, task: m.task, when: m.when, told: !!m.told })), wakesLeft: PEER_WAKES - l.wakes, messages: entries.length, waiting: waiting(l.id) };
          if (a.link === undefined) return head;
          // Newest last; the oldest go first when the total is too long.
          let total = 0;
          const texts: object[] = [];
          for (const e of entries.slice(-(a.lastN ?? 20)).reverse()) {
            if ((total += e.text.length) > MAX_READ) break;
            texts.unshift({ at: new Date(e.at).toISOString(), from: e.from, to: e.to, text: e.text, delivered: e.result });
          }
          return { ...head, texts };
        }),
    };
  }

  /** A worker went away. While its entry stays (only unloaded), it stays on its links. */
  async function removed(id: string) {
    for (const o of parked.get(id) ?? []) drop(id, o, "the worker was removed");
    parked.delete(id);
    for (const key of [...waits.keys()]) {
      const [waiter, peer] = key.split("\0");
      if (waiter !== id && peer !== id) continue;
      if (waiter !== id) waits.get(key)!(new ToolError("The worker you waited for was removed."));
      waits.delete(key);
    }
    if (deps.linkOf(id)?.coordinatorId) return;
    for (const [c, e] of deps.links.entries()) if (e.peerLinks?.some((l) => l.members.some((m) => m.id === id))) await live(c);
  }

  /** A /clear handed session `from` to `to`: its links as a coordinator and its place on others' links move. */
  function moved(from: string, to: string) {
    const own = stored(from);
    if (own.length) {
      save(to, () => own);
      save(from, () => []);
    }
    for (const [c, e] of deps.links.entries())
      if (e.peerLinks?.some((l) => l.members.some((m) => m.id === from))) save(c, (ls) => ls.map((l) => ({ ...l, members: l.members.map((m) => (m.id === from ? { ...m, id: to } : m)) })));
    const id = (x: string) => (x === from ? to : x);
    for (const [receiver, list] of [...parked]) {
      parked.delete(receiver);
      parked.set(id(receiver), list.map((o) => ({ ...o, coordinator: id(o.coordinator), msg: { ...o.msg, from: id(o.msg.from) } })));
    }
    for (const [key, done] of [...waits]) {
      const [waiter, peer] = key.split("\0");
      waits.delete(key);
      waits.set(`${id(waiter!)}\0${id(peer!)}`, done);
    }
  }

  return {
    send,
    fromSide,
    fromHub,
    /** As a Side: this Hub connection takes requests; returns its detach. */
    attachHub(send: (m: ServerMessage) => void) {
      hubs.add(send);
      // A connection that ends answers none of its open requests.
      return () => {
        if (!hubs.delete(send)) return;
        for (const { hub, answer } of [...asked.values()]) if (hub === send) answer({ error: { code: "gone", message: "" } });
      };
    },
    answered: (a: { id: string } & Asked) => asked.get(a.id)?.answer(a),
    /** As a Side: the workers below `id` here. */
    tree: (id: string): PeerTreeResult => ({ workers: localBelow(id).map((n) => ({ id: n.id, path: n.path, chain: n.chain })) }),
    check,
    link,
    row,
    tell,
    unlink,
    list,
    withIntro,
    flush,
    waiting: (id: string) => parked.has(id),
    stopped,
    removed,
    moved,
    shutdown() {
      for (const done of waits.values()) done(new ToolError("The claude-ui daemon stopped while waiting for the reply."));
      waits.clear();
    },
  };
}
