// @module-tag contract
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, isAbsolute } from "node:path";
import { describe, expect, it } from "vitest";
import { createOutsideGrants } from "../src/outside-grants.ts";
import { canSymlink } from "./symlink-support.ts";

const tmp = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
const root = tmp("og-root-");
const out = tmp("og-out-");
writeFileSync(join(root, "in.txt"), "x");
writeFileSync(join(out, "b.txt"), "x");
mkdirSync(join(out, "dir"));
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
};
const allowed = (p: unknown) => {
  const c = typeof p === "string" && isAbsolute(p) ? real(p) : undefined;
  const rel = c ? relative(root, c) : "..";
  return c && !rel.startsWith("..") && !isAbsolute(rel) ? c : undefined;
};
const mk = () => createOutsideGrants({ real, allowed, refused: (p) => p.startsWith("\\\\") });

describe("outside grants (GH-1112)", () => {
  it("inside the roots needs no grant; outside asks, then is granted", () => {
    const g = mk();
    expect(g.check(join(root, "in.txt"), true)).toMatchObject({ kind: "file", state: "inside" });
    expect(g.check(join(out, "b.txt"), true)).toEqual({ path: join(out, "b.txt"), kind: "file", state: "ask" });
    expect(g.readable(join(out, "b.txt"))).toBeUndefined();
    expect(g.grant(join(out, "b.txt"), true)).toMatchObject({ state: "granted" });
    expect(g.check(join(out, "b.txt"), true)).toMatchObject({ state: "granted" });
    expect(g.readable(join(out, "b.txt"))).toBe(join(out, "b.txt"));
  });
  it("a browser that is not local gets not_local before any file check, also for a missing path", () => {
    const g = mk();
    for (const p of [join(out, "b.txt"), join(out, "missing.txt")]) {
      expect(g.check(p, false)).toMatchObject({ code: "not_local" });
      expect(g.grant(p, false)).toMatchObject({ code: "not_local" });
    }
    expect(g.check(join(root, "in.txt"), false)).toMatchObject({ state: "inside" });
  });
  it("a folder is never granted, a missing path is not_found, a relative path is bad_request", () => {
    const g = mk();
    expect(g.check(join(out, "dir"), true)).toMatchObject({ kind: "dir", state: "ask" });
    expect(g.grant(join(out, "dir"), true)).toMatchObject({ code: "not_a_file" });
    expect(g.grant(join(out, "nope.txt"), true)).toMatchObject({ code: "not_found" });
    expect(g.check("b.txt", true)).toMatchObject({ code: "bad_request" });
    expect(g.check(42, true)).toMatchObject({ code: "bad_request" });
  });
  it.each(["\\\\server\\share\\a.txt"])("a refused path (%s) is path_not_allowed", (p) => {
    const g = mk();
    expect(g.check(p, true)).toMatchObject({ code: "path_not_allowed" });
    expect(g.grant(p, true)).toMatchObject({ code: "path_not_allowed" });
    expect(g.readable(p)).toBeUndefined();
  });
  it.skipIf(!canSymlink)("a link to a granted file resolves to the same grant", () => {
    const g = mk();
    const link = join(tmp("og-link-"), "l.txt");
    symlinkSync(join(out, "b.txt"), link);
    expect(g.grant(link, true)).toMatchObject({ path: join(out, "b.txt"), state: "granted" });
    expect(g.readable(join(out, "b.txt"))).toBe(join(out, "b.txt"));
  });
});
