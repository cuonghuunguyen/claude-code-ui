// Read-only grants for single files outside the allowlisted roots (docs/spec.md "Security", GH-1112).
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { FsOutsideResult } from "@claude-ui/protocol";

export type OutsideDeps = { real: (p: string) => string | undefined; refused: (p: string) => boolean; allowed: (p: unknown) => string | undefined };
export type OutsideFail = { code: "bad_request" | "path_not_allowed" | "not_local" | "not_found" | "not_a_file"; message: string };

const kindOf = (p: string): "file" | "dir" | undefined => {
  try {
    const st = statSync(p);
    return st.isDirectory() ? "dir" : st.isFile() ? "file" : undefined;
  } catch {
    return undefined;
  }
};

/** Granted canonical file paths, kept for the daemon's lifetime. A grant allows reading on a connection from the daemon machine only. */
export function createOutsideGrants(d: OutsideDeps) {
  const granted = new Set<string>();
  const fail = (code: OutsideFail["code"], message: string): OutsideFail => ({ code, message });

  function check(path: unknown, local: boolean): FsOutsideResult | OutsideFail {
    if (typeof path !== "string" || path.includes("\0") || path.length > 4096) return fail("bad_request", "path must be an absolute path");
    if (d.refused(path)) return fail("path_not_allowed", `UNC and device paths are refused: ${path}`);
    if (!isAbsolute(path)) return fail("bad_request", "path must be an absolute path");
    const inside = d.allowed(path);
    if (inside) {
      const kind = kindOf(inside);
      return kind ? { path: inside, kind, state: "inside" } : fail("not_a_file", `not a file or folder: ${path}`);
    }
    // A remote browser learns nothing about a path outside the roots: nothing of it is returned, not even that it is missing.
    if (!local) return fail("not_local", "Only a browser on the daemon machine can open a file outside the allowed folders");
    const canon = d.real(path);
    if (!canon) return fail("not_found", `no such file or folder: ${path}`);
    if (d.refused(canon)) return fail("path_not_allowed", `UNC and device paths are refused: ${canon}`);
    const kind = kindOf(canon);
    if (!kind) return fail("not_a_file", `not a file or folder: ${path}`);
    return { path: canon, kind, state: granted.has(canon) ? "granted" : "ask" };
  }

  function grant(path: unknown, local: boolean): FsOutsideResult | OutsideFail {
    const x = check(path, local);
    if ("code" in x || x.state === "inside") return x;
    if (x.kind === "dir") return fail("not_a_file", `a folder cannot be granted: ${x.path}`);
    granted.add(x.path);
    return { ...x, state: "granted" };
  }

  /** The canonical path of a granted file, or undefined. */
  function readable(path: unknown): string | undefined {
    if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0") || d.refused(path)) return undefined;
    const canon = d.real(path);
    return canon && !d.refused(canon) && granted.has(canon) ? canon : undefined;
  }

  return { check, grant, readable };
}
export type OutsideGrants = ReturnType<typeof createOutsideGrants>;
