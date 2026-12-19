// Batch Assistant tools (GH-1288): per-item results, never all-or-nothing.
import { ToolError } from "../daemon-mcp.ts";

/** Most items per call: session_send (each item is a turn), watch/unwatch (as session_wait), request_access. */
export const BATCH = { send: 20, watch: 50, access: 20 } as const;

export type ItemResult = { [k: string]: unknown; ok: boolean; error?: string };

/**
 * Runs `one` for each id in order; a thrown ToolError becomes that item's `error`, any other error is logged and becomes
 * `<tool> failed: <message>`. A repeated id is refused ("Listed twice.") unless `allowRepeat`. `unticked` ids (dropped by the
 * user on the approval card) are not run: they come back after the run ones as "Unticked by the user.".
 */
export async function eachItem(ids: string[], key: string, one: (id: string, i: number) => Promise<Record<string, unknown> | void>, tool: string, unticked: string[] = [], allowRepeat = false): Promise<ItemResult[]> {
  const out: ItemResult[] = [];
  const seen = new Set<string>();
  for (const [i, id] of ids.entries()) {
    if (!allowRepeat && seen.has(id)) {
      out.push({ [key]: id, ok: false, error: "Listed twice." });
      continue;
    }
    seen.add(id);
    try {
      out.push({ [key]: id, ok: true, ...(await one(id, i)) });
    } catch (err) {
      if (err instanceof ToolError) out.push({ [key]: id, ok: false, error: err.message });
      else {
        console.error(`${tool} failed:`, err);
        out.push({ [key]: id, ok: false, error: `${tool} failed: ${(err as Error).message}` });
      }
    }
  }
  for (const id of unticked) out.push({ [key]: id, ok: false, error: "Unticked by the user." });
  return out;
}

/** Throws `msg` unless exactly one of `keys` is given. */
export function exactlyOne(a: Record<string, unknown>, keys: string[], msg: string) {
  if (keys.filter((k) => a[k] !== undefined).length !== 1) throw new ToolError(msg);
}
