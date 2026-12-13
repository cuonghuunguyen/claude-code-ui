// @module-tag user-visible
// Ported from packages/web/src/file-links.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// The other cases of that file (markdown rendering of file references) live in files/file-links.svelte.test.ts.
import { expect, it, vi } from "vitest";

it("resolveBareName: one match opens it, several pick, none is missing, a path with a folder is not looked up", async () => {
  const { resolveBareName } = await import("@/files/file-links.ts");
  const find = (paths: string[]) => vi.fn(async () => paths);
  expect(await resolveBareName("/w/A.java", "/w", find(["src/main/A.java", "src/main/A.javaX", "src/"]))).toEqual({ open: "/w/src/main/A.java" });
  expect(await resolveBareName("/w/A.java", "/w", find(["x/A.java", "y/A.java"]))).toEqual({ pick: "A.java" });
  expect(await resolveBareName("/w/A.java", "/w", find(["x/B.java"]))).toEqual({ missing: "A.java" });
  expect(await resolveBareName("/w/package.json", "/w", find(["package.json", "web/package.json"]))).toEqual({ open: "/w/package.json" });
  expect(await resolveBareName("/w/readme.md", "/w", find(["docs/README.md"]))).toEqual({ open: "/w/docs/README.md" });
  const never = find([]);
  expect(await resolveBareName("/w/src/A.java", "/w", never)).toBeUndefined();
  expect(never).not.toHaveBeenCalled();
});
