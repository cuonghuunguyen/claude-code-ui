// The parts of a session view as an immutable map whose newest version is cheap to extend.
import type { Part } from "@claude-ui/protocol";

/** A full copy every this many updates: an old version someone still holds keeps at most this many replaced parts alive. */
const COPY_EVERY = 256;

/**
 * Immutable to every reader. `with` hands the native Map to the new version and leaves in the old one only how to undo the change, so a streamed
 * event does not copy the map; an old version that is read again (rare) builds its own copy first.
 */
export class PartsMap implements ReadonlyMap<string, Part> {
  #own: Map<string, Part> | undefined;
  #undo: { next: PartsMap; id: string; old: Part | undefined } | undefined;
  #age: number;

  /** `own` is not copied: the caller gives it away. */
  constructor(own: Map<string, Part>, age = 0) {
    this.#own = own;
    this.#age = age;
  }

  with(part: Part): PartsMap {
    const own = this.#map();
    if (this.#age >= COPY_EVERY) return new PartsMap(new Map(own).set(part.id, part));
    const next = new PartsMap(own, this.#age + 1);
    this.#undo = { next, id: part.id, old: own.get(part.id) };
    this.#own = undefined;
    own.set(part.id, part);
    return next;
  }

  #map(): Map<string, Part> {
    if (this.#own) return this.#own;
    const undo = [];
    let v: PartsMap = this;
    for (; !v.#own; v = v.#undo!.next) undo.push(v.#undo!);
    const own = new Map(v.#own);
    for (const u of undo.reverse()) u.old ? own.set(u.id, u.old) : own.delete(u.id);
    this.#undo = undefined;
    return (this.#own = own);
  }

  get size() {
    return this.#map().size;
  }
  get(id: string) {
    return this.#map().get(id);
  }
  has(id: string) {
    return this.#map().has(id);
  }
  keys() {
    return this.#map().keys();
  }
  values() {
    return this.#map().values();
  }
  entries() {
    return this.#map().entries();
  }
  [Symbol.iterator]() {
    return this.entries();
  }
  forEach(f: (p: Part, id: string, m: ReadonlyMap<string, Part>) => void) {
    this.#map().forEach((p, id) => f(p, id, this));
  }
}

/** `parts` with `part` added or replaced; `parts` itself keeps its content. */
export const withPart = (parts: ReadonlyMap<string, Part>, part: Part): PartsMap => (parts instanceof PartsMap ? parts : new PartsMap(new Map(parts))).with(part);
