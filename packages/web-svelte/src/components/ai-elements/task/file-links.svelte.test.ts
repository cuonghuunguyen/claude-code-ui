// @module-tag user-visible
// Ported from packages/web/src/file-links.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { expect, it, vi } from "vitest";
import MessageResponse from "@/markdown/message-response.svelte";
import { FILE_LINK_PROPS, FileBaseContext, FileLinkContext } from "@/files/file-links.ts";
import CwdContext from "@/transcript/tool-card.svelte";

const MD = "Edit `src/a.ts:12` and `process.env`, see [the doc](docs/x.md#L3), [up](./y.md), [web](https://example.com/a) and [none](README).";

async function render(open: ((p: string, l?: number) => void) | undefined, base?: { base: string; root: string }) {
  const el = document.createElement("div");
  const root = createRoot(el);
  root.render(CwdContext, { value: "/w", /* TODO(codemod): children of <CwdContext>: <FileLinkContext value={open}>
          <FileBaseContext value={base}>
            <MessageResponse mode="static" {...FILE_LINK_PROPS}>
              {MD}
            </MessageResponse>
          </F */ }); await settle();
  await ((await new Promise((r) => setTimeout(r, 50)))); await settle();
  return { el, done: () => act(() => root.render(null)) };
}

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
