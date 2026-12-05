// Workspace states: projects (create worktree, clean up, open project, sides).
import type { Page } from "@playwright/test";
import type { SideCheck, SideInfo } from "@claude-ui/protocol";
import { DEMO } from "../common.ts";
import { sceneMap, wsScene, type WsState } from "./base.ts";
import { folders, listReply, local, STATUS, WORKTREES } from "./projects-data.ts";

/** The command palette (mod+k) runs `title`. */
async function palette(page: Page, title: string): Promise<void> {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByTestId("palette-input").fill(title);
  await page.getByTestId("palette").getByRole("option").first().click();
}

/** Opens the Open project dialog from the sidebar (phone: through the drawer). */
async function openProject(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1440) < 640) await page.getByTestId("open-drawer").click();
  // The lazy dialog chunk may load late on a cold dev server: click again when nothing opened.
  for (let i = 0; i < 4; i++) {
    await page.getByTestId("open-project").click();
    if (await page.getByTestId("open-project-dialog").waitFor({ timeout: 10_000 }).then(() => true, () => false)) return;
  }
  await page.getByTestId("open-project-dialog").waitFor();
}

const docker: SideInfo = { id: "docker:demo-shop-dev", label: "demo-shop-dev", state: "off" };
const dockerReplies = (check: SideCheck) => ({ "session.list": listReply({ sides: [local, docker], docker: "ok" }), "fs.list": folders, "side.check": check });
const openDocker = async (page: Page) => {
  await openProject(page);
  await page.getByRole("radio", { name: "Docker" }).click();
  await page.getByTestId("container-row").first().click();
};

export const STATES: WsState[] = [
  {
    name: "ws-worktree-create",
    scene: wsScene("files", {
      worktrees: WORKTREES,
      replies: {
        "fs.search": { paths: [] },
        "worktree.branches": { branches: [{ name: "main", local: true, remote: "origin" }, { name: "feature/coupon-codes", local: true, worktree: "/home/demo/demo-shop-worktrees/coupon-codes" }, { name: "release/1.4", local: false, remote: "origin" }], defaultBase: "origin/main", fetched: true },
      },
    }),
    steps: async (page) => {
      await palette(page, "New worktree");
      await page.getByTestId("create-worktree-name").waitFor();
      await page.getByTestId("create-worktree-name").fill("checkout-redesign");
      await page.getByTestId("create-worktree-branch").waitFor();
    },
  },
  {
    name: "ws-worktree-cleanup",
    scene: wsScene("files", {
      worktrees: WORKTREES,
      replies: {
        "fs.search": { paths: [] },
        "worktree.cached": { statuses: {} },
        "worktree.status": (req: { path?: unknown }) => STATUS[String(req.path)] ?? {},
        "git.fetch": {},
      },
    }),
    steps: async (page) => {
      await palette(page, "Clean up");
      await page.getByTestId("cleanup-dialog").waitFor();
      await page.getByTestId("cleanup-badge").first().waitFor();
      await page.getByTestId("cleanup-row").nth(3).getByTestId("cleanup-badge").waitFor();
    },
  },
  {
    name: "ws-open-project-local",
    scene: wsScene("files", { replies: { "fs.list": folders } }),
    steps: async (page) => {
      await openProject(page);
      await page.getByTestId("folder-row").first().waitFor();
    },
  },
  {
    name: "ws-open-project-ssh",
    scene: wsScene("files", { replies: { "session.list": listReply({ sides: [local, { id: "ssh:build-box", label: "build-box", state: "ready" }], ssh: true }), "fs.list": folders } }),
    steps: async (page) => {
      await openProject(page);
      await page.getByRole("radio", { name: "SSH" }).click();
      await page.getByTestId("add-ssh-host").click();
      await page.getByRole("textbox", { name: "ssh command of the host" }).fill("ssh alice@example.com -p 2222");
      await page.getByTestId("add-ssh-host-preview").waitFor();
    },
  },
  {
    name: "ws-side-panel",
    scene: wsScene("files", {
      replies: dockerReplies({ verdict: "install", key: "demo", facts: { reachable: true, installed: "none", writable: ["/tmp"], target: { arch: "x64", libc: "glibc", glibc: "2.36" }, install: { method: "bundle", parts: "cached" }, tools: { tar: true, gzip: true, npm: false, git: true, cxxRuntime: true } } }),
    }),
    steps: async (page) => {
      await openDocker(page);
      await page.getByTestId("side-check-row").first().waitFor();
    },
  },
  {
    name: "ws-container-needs",
    scene: wsScene("files", {
      replies: dockerReplies({ verdict: "install", key: "demo", facts: { reachable: true, installed: "none", node: "16.20.0", nodeOk: false, buildTools: { make: true, python3: false, cxx: true }, writable: ["/tmp"], target: { arch: "arm64", libc: "musl" }, install: { method: "npm", reason: "this container uses musl" }, tools: { tar: true, gzip: true, npm: true, git: false, cxxRuntime: true }, network: true } }),
    }),
    steps: async (page) => {
      await openDocker(page);
      await page.getByTestId("container-needs").waitFor();
      await page.getByTestId("container-needs").getByText("What this container needs").click();
      await page.getByTestId("needs-row").first().waitFor();
      await page.getByTestId("needs-row").last().scrollIntoViewIfNeeded();
    },
  },
];
export const scenes = sceneMap(STATES);
