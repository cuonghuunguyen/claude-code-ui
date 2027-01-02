// Peer links (docs/spec.md "Peer links", ADR 0024): workers of one worker tree that a coordinator linked send each other Peer
// messages. orchestration.ts owns the tools and the worker lookup; the links, their budget and what waits are here.
import { randomUUID } from "node:crypto";
import { peerMessageText, PEER_LINK, type PeerMessage } from "@claude-ui/protocol";
import { checkLive, STOPPED_CALL } from "./daemon-mcp.ts";
import type { Link, PeerLink, PeerMember, SessionSettingsStore } from "./session-settings.ts";
import { MAX_READ } from "./session-text.ts";
import { ToolError } from "./tool-error.ts";

export const PEER_TEXT_MAX = 4000;
export const PEER_WAIT_MS = 600_000;
export const PEER_WAKES = 3;
const LOG_MAX = 100;

const NO_LINK = "You have no Peer link. Ask your coordinator to link you with that worker (peer_link); until then report to your coordinator.";
const STOPPED = (to: string) => `${to} was stopped by the user or its coordinator and is not woken. Report to your coordinator.`;
const NO_WAKE = (to: string) => `This link has used its ${PEER_WAKES} wakes, and ${to} is finished. Report to your coordinator: it can renew the link.`;
const OLD_SIDE = (to: string, side: string) => `${to} runs on ${side}, which runs an older Claude UI that cannot pass Peer messages. Update it (Settings > Sides).`;

/** A worker below a coordinator. `path`: worker names from the coordinator's own worker down to it; `chain`: their session IDs. */
type Node = { id: string; path: string; chain: string[]; side?: string };
/** A link that covers a worker: `me` is that worker, `covered` every worker the link covers. */
type Spot = { coordinator: string; link: PeerLink; covered: Node[]; me: Node };
type Delivery = "reply" | "running turn" | "wake" | "waiting";
type Entry = { at: number; from: string; to: string; text: string; result: string };
/** One wake of a link. */
type Budget = { spend(): boolean; refund(): void };
type Outgoing = { msg: PeerMessage; linkId: string; coordinator: string; entry?: Entry };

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
  waitMs?: number;
};

const busy = (s: Handle) => ["running", "needs_input"].includes(s.info().state);

export function createPeerLinks<H extends Handle>(deps: PeerDeps<H>) {
  const waitMs = deps.waitMs ?? PEER_WAIT_MS;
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

  /** Every worker below `c`, any depth. */
  const below = (c: string): Node[] => {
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

  /** The links of `coordinator` that still have two members; a member that is no worker below it any more goes. */
  const live = (coordinator: string): PeerLink[] => {
    const all = stored(coordinator);
    if (!all.length) return [];
    const ids = new Set(below(coordinator).map((n) => n.id));
    if (all.every((l) => l.members.every((m) => ids.has(m.id)))) return all;
    save(coordinator, (ls) => ls.map((l) => ({ ...l, members: l.members.filter((m) => ids.has(m.id)) })).filter((l) => l.members.length >= 2));
    const kept = stored(coordinator);
    for (const l of all) if (!kept.some((k) => k.id === l.id)) log.delete(l.id);
    return kept;
  };

  /** The links that cover `from`, the nearest coordinator above `anchor` first. */
  const reach = (from: string, anchor = from): Spot[] => {
    const out: Spot[] = [];
    let c = deps.linkOf(anchor)?.coordinatorId;
    for (let i = 0; c && i < 20; c = deps.linkOf(c)?.coordinatorId, i++) {
      const links = live(c);
      if (!links.length) continue;
      const nodes = below(c);
      for (const link of links) {
        const ids = new Set(link.members.map((m) => m.id));
        const covered = nodes.filter((n) => n.chain.some((id) => ids.has(id)));
        const me = covered.find((n) => n.id === from);
        if (me) out.push({ coordinator: c, link, covered, me });
      }
    }
    return out;
  };

  /** `to` (a path or a session ID) among the spots: at the nearest coordinator that has it, a link with a Wake left first. */
  const find = (spots: Spot[], from: string, to: string): { spot: Spot; node: Node } | undefined => {
    const hits = spots.flatMap((spot) => spot.covered.filter((n) => n.id !== from && (n.path === to || n.id === to)).map((node) => ({ spot, node })));
    const near = hits.filter((h) => h.spot.coordinator === hits[0]!.spot.coordinator);
    return near.find((h) => h.spot.link.wakes < PEER_WAKES) ?? near[0];
  };

  /** The name `receiver` writes to `target` with: its path, or its session ID when the path means another session to `receiver`. */
  const address = (receiver: string, target: string, path: string) => {
    const hit = find(reach(receiver), receiver, path);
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
    const c = deps.linkOf(id)?.coordinatorId;
    // A member can be below a worker of the link's coordinator.
    for (let cur = c, i = 0; cur && i < 20; cur = deps.linkOf(cur)?.coordinatorId, i++)
      for (const link of live(cur)) {
        const member = link.members.find((m) => m.id === id && !m.told);
        if (member) out.push({ coordinator: cur, link, member });
      }
    return out;
  };
  const markTold = (coordinator: string, linkId: string, id: string) => change(coordinator, linkId, (l) => ({ ...l, members: l.members.map((m) => (m.id === id ? { ...m, told: true } : m)) }));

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

  /** Steers the intro into members that run now; the others get it with their next prompt. */
  async function tell(coordinator: string, linkId: string) {
    for (const m of stored(coordinator).find((l) => l.id === linkId)?.members ?? []) {
      const l = deps.linkOf(m.id);
      if (m.told || !l?.coordinatorId || !l.name) continue;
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

  /** Puts `msg` into the turn of `node` or wakes it. `to`: the name the sender used. */
  async function receive(node: Node, to: string, msg: PeerMessage, park: Omit<Outgoing, "msg">, budget: Budget, signal?: AbortSignal): Promise<Delivery> {
    if (node.side) throw new ToolError(OLD_SIDE(to, deps.sideLabel(node.side)));
    const key = `${node.id}\0${msg.from}`;
    const waiter = waits.get(key);
    if (waiter) {
      checkLive(signal);
      waits.delete(key);
      waiter({ text: msg.text });
      return "reply";
    }
    const l = deps.linkOf(node.id)!;
    const s = await deps.worker(l.coordinatorId!, l.name!);
    await waking.get(node.id);
    checkLive(signal);
    // No await from here to the mark: a parallel message sees this one.
    if (busy(s) || deps.starting.has(s.id)) {
      const err = await prompt(s, peerMessageText({ ...msg, wake: false }), signal);
      if (err) throw new ToolError(`Not sent to ${to}: ${err}`);
      return "running turn";
    }
    if (deps.linkOf(s.id)?.stopped) throw new ToolError(STOPPED(to));
    const queued = parked.get(s.id);
    if (queued) {
      queued.push({ ...park, msg });
      return "waiting";
    }
    if (!budget.spend()) throw new ToolError(NO_WAKE(to));
    if (!s.live() && deps.placeHit(l.coordinatorId!)) {
      parked.set(s.id, [{ ...park, msg }]);
      return "waiting";
    }
    const err = await wakeUp(s, msg, signal).catch((e: Error) => {
      budget.refund();
      throw e;
    });
    if (err) {
      budget.refund();
      throw new ToolError(`Not sent to ${to}: ${err}`);
    }
    return "wake";
  }

  /** The first prompt of a Wake; the worker counts toward the caps from here. */
  async function wakeUp(s: H, msg: PeerMessage, signal?: AbortSignal): Promise<string | undefined> {
    deps.starting.add(s.id);
    const before = s.activity().progress;
    const sent = prompt(s, peerMessageText({ ...msg, wake: true }), signal);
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

  async function send(from: string, a: { to: string; text: string; waitForReply?: boolean }, signal?: AbortSignal) {
    const spots = reach(from);
    if (!spots.length) throw new ToolError(NO_LINK);
    const hit = find(spots, from, a.to);
    if (!hit) {
      if (spots.some((s) => s.me.path === a.to || a.to === from)) throw new ToolError(`${a.to} is you.`);
      const peers = new Set(spots.flatMap((s) => s.covered.filter((n) => n.id !== from).map((n) => n.path)));
      throw new ToolError(`No Peer ${a.to}. Your Peers: ${[...peers].join(", ")}.`);
    }
    const { spot, node } = hit;
    const msg: PeerMessage = { from, name: address(node.id, from, spot.me.path), wake: false, waits: !!a.waitForReply, text: a.text };
    const key = `${from}\0${node.id}`;
    let reply: Promise<{ text: string } | Error> | undefined;
    let answered: string | undefined;
    if (a.waitForReply) {
      if (waits.has(key)) throw new ToolError(`You already wait for a reply of ${a.to}.`);
      reply = new Promise((resolve) =>
        waits.set(key, (r) => {
          if (!(r instanceof Error)) answered = r.text;
          resolve(r);
        }),
      );
    }
    const entry: Entry = { at: Date.now(), from: spot.me.path, to: node.path, text: a.text, result: "" };
    const note = () => deps.placeHit(deps.linkOf(node.id)?.coordinatorId ?? spot.coordinator);
    let delivered: Delivery;
    try {
      delivered = await receive(node, a.to, msg, { linkId: spot.link.id, coordinator: spot.coordinator, entry }, budgetOf(spot.coordinator, spot.link.id), signal);
    } catch (e) {
      if (reply) waits.delete(key);
      // The reply is here already: it must not be lost with the error.
      if (answered !== undefined) return { to: a.to, sessionId: node.id, reply: answered, note: (e as Error).message };
      throw e;
    }
    entry.result = delivered;
    record(spot.link.id, entry);
    const out = { to: a.to, sessionId: node.id, delivered, ...(delivered === "waiting" && { note: `${note() ?? "A message waits already."} The message is sent when a worker ends. Do not send it again.` }) };
    if (!reply) return out;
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
    if (r === "timeout") return { ...out, timedOut: true };
    if (r instanceof Error) throw r;
    return { ...out, reply: r.text };
  }

  /** A message that waited is not sent after all: the log and a sender that waits learn it. */
  const drop = (receiver: string, o: Outgoing, why: string) => {
    if (o.entry) o.entry.result = `dropped: ${why}`;
    const key = `${o.msg.from}\0${receiver}`;
    const waiter = waits.get(key);
    waits.delete(key);
    waiter?.(new ToolError(`Not sent to ${o.entry?.to ?? receiver}: ${why}`));
  };

  /** Sends what waits for one receiver, through all checks again. Nothing changes while the caps are still full. */
  async function flushOne(id: string) {
    const first = parked.get(id)?.[0];
    if (!first) return;
    const budget = budgetOf(first.coordinator, first.linkId);
    const gone = (why: string) => {
      const list = parked.get(id);
      parked.delete(id);
      budget.refund();
      for (const o of list ?? []) drop(id, o, why);
    };
    const covers = () => reach(id).some((s) => s.link.id === first.linkId && s.covered.some((n) => n.id === first.msg.from));
    const l = deps.linkOf(id);
    if (!l?.coordinatorId || !l.name || !covers()) return gone("the Peer link ended");
    let s: H;
    try {
      s = await deps.worker(l.coordinatorId, l.name);
    } catch (e) {
      return gone((e as Error).message);
    }
    if (!parked.has(id)) return;
    const running = busy(s) || deps.starting.has(id);
    if (!running) {
      if (deps.linkOf(id)?.stopped) return gone(STOPPED(l.name));
      if (!s.live() && deps.placeHit(l.coordinatorId)) return;
    }
    const list = parked.get(id)!;
    parked.delete(id);
    // The first message paid a Wake: refunded when the worker runs already.
    if (running) budget.refund();
    for (const [i, o] of list.entries()) {
      const wake = i === 0 && !running;
      const err = await (wake ? wakeUp(s, o.msg) : prompt(s, peerMessageText({ ...o.msg, wake: false }))).catch((e: Error) => e.message);
      if (err) {
        if (wake) budget.refund();
        drop(id, o, err);
      } else if (o.entry) o.entry.result = wake ? "wake" : "running turn";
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
    const ids = live(coordinator).map((l) => `${l.id} (${l.topic})`);
    return new ToolError(`No Peer link ${id}. ${ids.length ? `Your links: ${ids.join(", ")}.` : "You have no Peer link."}`);
  };

  /** worker_start `peers`: the named link and workers exist. */
  function check(coordinator: string, linkId: string | undefined, names: string[]) {
    if (linkId !== undefined && !live(coordinator).some((l) => l.id === linkId)) throw unknownLink(coordinator, linkId);
    const nodes = below(coordinator);
    for (const n of names) member(nodes, n);
  }

  const member = (nodes: Node[], name: string): Node => {
    const node = nodes.find((n) => n.path === name);
    if (!node) throw new ToolError(`No worker ${name}. Your workers: ${nodes.map((n) => n.path).join(", ") || "none"}.`);
    if (node.side) throw new ToolError(OLD_SIDE(name, deps.sideLabel(node.side)));
    return node;
  };

  /** peer_link: a new link, or a renewal (wakes back to 0) with workers added or changed. Throws before anything is changed. */
  function link(coordinator: string, a: { link?: string; topic?: string; workers?: { name: string; task: string; when: string }[] }) {
    const nodes = below(coordinator);
    const given = (a.workers ?? []).map((w) => {
      const node = member(nodes, w.name);
      return { id: node.id, path: node.path, task: w.task, when: w.when } satisfies PeerMember;
    });
    const old = a.link === undefined ? undefined : live(coordinator).find((l) => l.id === a.link);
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
      wakes: 0,
      at: old?.at ?? Date.now(),
    };
    deps.links.peerLinks(coordinator, (ls) => (old ? ls.map((l) => (l.id === next.id ? next : l)) : [...ls, next]));
    return next.id;
  }

  const row = (coordinator: string, id: string) => {
    const l = stored(coordinator).find((x) => x.id === id)!;
    return { link: l.id, topic: l.topic, wakesLeft: PEER_WAKES - l.wakes, peers: l.members.map((m) => ({ name: m.path, told: !!m.told })) };
  };

  function unlink(coordinator: string, id: string) {
    if (!live(coordinator).some((l) => l.id === id)) throw unknownLink(coordinator, id);
    deps.links.peerLinks(coordinator, (ls) => ls.filter((l) => l.id !== id));
    log.delete(id);
    return { link: id, ended: true };
  }

  function list(coordinator: string, a: { link?: string; lastN?: number }) {
    const all = live(coordinator);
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
  function removed(id: string) {
    for (const o of parked.get(id) ?? []) drop(id, o, "the worker was removed");
    parked.delete(id);
    for (const key of [...waits.keys()]) {
      const [waiter, peer] = key.split("\0");
      if (waiter !== id && peer !== id) continue;
      if (waiter !== id) waits.get(key)!(new ToolError("The worker you waited for was removed."));
      waits.delete(key);
    }
    if (deps.linkOf(id)?.coordinatorId) return;
    for (const [c, e] of deps.links.entries()) if (e.peerLinks?.some((l) => l.members.some((m) => m.id === id))) live(c);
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
    check,
    link,
    row,
    tell,
    unlink,
    list,
    withIntro,
    flush,
    waiting: (id: string) => parked.has(id),
    removed,
    moved,
    shutdown() {
      for (const done of waits.values()) done(new ToolError("The claude-ui daemon stopped while waiting for the reply."));
      waits.clear();
    },
  };
}
