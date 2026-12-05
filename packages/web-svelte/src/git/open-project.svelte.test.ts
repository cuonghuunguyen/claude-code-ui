// @module-tag user-visible
import type { FsEntry, RecentProject, SideCheck, SideInfo } from "@claude-ui/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, click, key, list, q, render, settle, typeInto } from "./open-project-test-utils.svelte.ts";

afterEach(cleanup);

const input = () => q<HTMLInputElement>("folder-input")!;
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="folder-row"]')].map((r) => r.textContent!.trim());
const recents = () => [...document.querySelectorAll<HTMLElement>('[data-testid="recent-row"]')];
const type = (v: string) => typeInto(input(), v);
const press = (k: string, init?: KeyboardEventInit) => key(input(), k, init);

describe("browser", () => {
  it("starts inside the only root and lists its folders, no dot folders, no files", async () => {
    await render();
    expect(input().value).toBe("/home/u/");
    expect(rows()).toEqual(["claude-ui/", "api/"]);
  });

  it("type-ahead filters, Tab lists the highlighted folder's subfolders, Enter picks the listed folder", async () => {
    const props = await render();
    await type("/home/u/cl");
    expect(rows()).toEqual(["claude-ui/"]);
    await press("Tab");
    expect(input().value).toBe("/home/u/claude-ui/");
    expect(rows()).toEqual(["packages/", "docs/"]);
    await press("Enter");
    expect(props.onPick).toHaveBeenCalledWith("/home/u/claude-ui");
  });

  it("Enter with a filter picks the best match; clicking a row lists its subfolders, Open picks the listed folder", async () => {
    const props = await render();
    await type("/home/u/a");
    await press("Enter");
    expect(props.onPick).toHaveBeenLastCalledWith("/home/u/api");
    await type("/home/u/");
    await click(document.querySelectorAll('[data-testid="folder-row"]')[0]!);
    expect(rows()).toEqual(["packages/", "docs/"]);
    await click(q("open-folder"));
    expect(props.onPick).toHaveBeenLastCalledWith("/home/u/claude-ui");
  });

  it("shows the daemon's refusal and an empty match", async () => {
    await render({ onPick: vi.fn(async () => Promise.reject(new Error("outside the allowlisted roots"))) });
    await type("/home/u/zzz");
    expect(document.body.textContent).toContain('No folder matches "zzz"');
    await type("/home/u/");
    await press("Enter");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("outside the allowlisted roots");
  });

  it("Tab and Shift+Tab wrap inside the dialog: focus never reaches the page behind it", async () => {
    await render();
    const close = document.querySelector<HTMLElement>('[aria-label="Close"]')!;
    const openButton = q("open-folder")!;
    const tab = (from: HTMLElement, shiftKey = false) => key(from, "Tab", { shiftKey });
    input().focus();
    await tab(input(), true);
    expect(document.activeElement).toBe(close);
    await tab(close, true);
    expect(document.activeElement).toBe(openButton);
    await tab(openButton);
    expect(document.activeElement).toBe(close);
    await tab(close);
    expect(document.activeElement).toBe(input());
  });

  it("closing without a pick gives the focus back to the opener; after a pick the focus goes to finalFocus", async () => {
    const trigger = document.createElement("button");
    const prompt = document.createElement("textarea");
    document.body.append(trigger, prompt);
    trigger.focus();
    const props = await render({ finalFocus: prompt });
    props.open = false;
    await settle(80);
    expect(document.activeElement).toBe(trigger);
    props.open = true;
    await settle(80);
    await click(q("open-folder"));
    props.open = false;
    await settle(80);
    expect(document.activeElement).toBe(prompt);
  });

  it("Enter, Tab and arrows while an input method composes the folder name go to the IME", async () => {
    const props = await render();
    await press("Enter", { isComposing: true });
    await press("Tab", { isComposing: true });
    expect(input().value).toBe("/home/u/");
    expect(props.onPick).not.toHaveBeenCalled();
  });
});

describe("recent projects", () => {
  const now = Date.now();
  const recent: RecentProject[] = [
    { cwd: "/home/u/api", sessionCount: 3, lastActivity: now - 5 * 60_000 },
    { cwd: "/home/u/old-one", sessionCount: 1, lastActivity: now - 3 * 3_600_000 },
    ...["a", "b", "c", "d"].map((n, i) => ({ cwd: `/home/u/${n}-proj`, sessionCount: 2, lastActivity: now - (i + 5) * 86_400_000 })),
  ];

  it("suggests the first 5 recent projects with session count and age; one click adds one", async () => {
    const props = await render({ recent });
    expect(document.body.textContent).toContain("Recent projects");
    expect(recents().map((r) => r.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      expect.stringMatching(/^api\s?\/home\/u\/api\s?3 sessions · 5m ago$/),
      expect.stringMatching(/^old-one\s?\/home\/u\/old-one\s?1 session · 3h ago$/),
      expect.stringContaining("a-proj"),
      expect.stringContaining("b-proj"),
      expect.stringContaining("c-proj"),
    ]);
    await click(recents()[1]!);
    expect(props.onPick).toHaveBeenCalledWith("/home/u/old-one");
  });

  it("typing filters the recent projects; Tab and Enter act on the typed folder, never on a recent", async () => {
    const props = await render({ recent: [{ cwd: "/home/u/old-api-2", sessionCount: 1, lastActivity: now }, ...recent] });
    await type("/home/u/api");
    expect(recents().map((r) => r.textContent)).toEqual([expect.stringContaining("old-api-2"), expect.stringContaining("api")]);
    expect(rows()).toEqual(["api/"]);
    await press("Tab");
    expect(input().value).toBe("/home/u/api/");
    await type("/home/u/api");
    await press("Enter");
    expect(props.onPick).toHaveBeenCalledWith("/home/u/api");
  });

  it("show only at the start level; Tab descends into the first folder; Enter picks a recent only after ArrowDown", async () => {
    const props = await render({ recent });
    await press("Tab");
    expect(input().value).toBe("/home/u/claude-ui/");
    expect(recents()).toHaveLength(0);
    expect(document.body.textContent).not.toContain("Recent projects");
    await type("/home/u/");
    expect(recents().length).toBeGreaterThan(0);
    await press("Enter");
    expect(props.onPick).toHaveBeenLastCalledWith("/home/u");
    await press("ArrowDown");
    await press("Enter");
    expect(props.onPick).toHaveBeenLastCalledWith("/home/u/api");
  });

  it("without recent projects the dialog shows no recent section", async () => {
    await render({ recent: [] });
    expect(document.body.textContent).not.toContain("Recent projects");
  });
});

describe("side chooser", () => {
  const S = (id: string, label: string, state: SideInfo["state"] = "ready", message?: string): SideInfo => ({ id, label, state, ...(message && { message }) });
  const sides = (wsl: SideInfo["state"] = "off"): SideInfo[] => [S("local", "Windows"), S("wsl:Ubuntu", "WSL: Ubuntu", wsl)];
  const winTree: Record<string, string[]> = { "C:\\Users\\me": ["proj"], "C:\\Users\\me\\proj": [] };
  const sideList = vi.fn(async (path?: string, side?: string): Promise<FsEntry[]> => {
    if (side && side !== "local") return list(path);
    if (!path) return [{ name: "C:\\Users\\me", path: "C:\\Users\\me", isDir: true }];
    return (winTree[path] ?? []).map((name) => ({ name, path: `${path}\\${name}`, isDir: true }));
  });
  const chk = (verdict: SideCheck["verdict"], more: Partial<SideCheck> = {}): SideCheck => ({
    verdict,
    key: "0.5.0-1",
    facts: { reachable: true, node: "v22.1.0", nodeOk: true, buildTools: { make: true, python3: true, cxx: true }, installed: verdict === "install" ? "none" : verdict === "update" ? "other" : "current" },
    ...more,
  });
  const kinds = () => [...document.querySelectorAll<HTMLElement>('[data-testid="side-kind"]')];
  const kind = (name: string) => kinds().find((k) => k.textContent!.trim() === name)!;
  const checked = () => kinds().filter((o) => o.getAttribute("aria-checked") === "true").map((o) => o.textContent!.trim());
  const withSides = (s: SideInfo[], over: Record<string, unknown> = {}) => {
    const onStartSide = vi.fn(async (_id: string, _setup?: string) => {});
    const onCheckSide = vi.fn(async (_id: string) => chk("install"));
    return render({ list: sideList, sides: s, onStartSide, onCheckSide, ...over }).then((props) => ({ props, onStartSide: (props.onStartSide ?? onStartSide) as typeof onStartSide, onCheckSide: (props.onCheckSide ?? onCheckSide) as typeof onCheckSide }));
  };

  it("one chip per kind; choosing WSL only checks the distro, Install sets it up, then it browses and picks on that side", async () => {
    let done!: () => void;
    const { props, onStartSide, onCheckSide } = await withSides(sides(), { onStartSide: vi.fn(() => new Promise<void>((r) => (done = r))) });
    expect(kinds().map((o) => o.textContent!.trim())).toEqual(["Windows", "WSL"]);
    expect(checked()).toEqual(["Windows"]);
    expect(q("side-target")).toBeNull();
    expect(input().value).toBe("C:\\Users\\me\\");
    await click(kind("WSL"));
    expect(onCheckSide).toHaveBeenCalledWith("wsl:Ubuntu");
    expect(onStartSide).not.toHaveBeenCalled();
    expect(q("side-install")!.textContent!.trim()).toBe("Install");
    expect(q("side-target")!.textContent).toContain("Ubuntu");
    await click(q("side-install"));
    expect(onStartSide).toHaveBeenCalledWith("wsl:Ubuntu", "needed");
    expect(q("side-status")!.textContent).toContain("Installing");
    done();
    await settle();
    expect(input().value).toBe("/home/u/");
    expect(document.activeElement).toBe(input());
    await click(q("open-folder"));
    expect(props.onPick).toHaveBeenCalledWith("/home/u", "wsl:Ubuntu");
    expect(localStorage.getItem("claude-ui.side")).toBe("wsl:Ubuntu");
  });

  it("a failed install says what to do and puts the focus on Retry; Retry installs again in the same mode", async () => {
    const msg = "Node.js 22 or newer is not installed in WSL: Ubuntu. Install it there (e.g. nvm install 22), then retry.";
    const onStartSide = vi.fn(async (_id: string, _s?: string) => {}).mockRejectedValueOnce(new Error(msg));
    await withSides(sides(), { onStartSide });
    await click(kind("WSL"));
    await click(q("side-install"));
    expect(q("side-status")!.textContent).toContain(msg);
    expect(document.activeElement).toBe(q("side-retry"));
    await click(q("side-retry"));
    expect(onStartSide).toHaveBeenCalledTimes(2);
    expect(onStartSide).toHaveBeenLastCalledWith("wsl:Ubuntu", "needed");
    expect(input().value).toBe("/home/u/");
  });

  it("a running side opens the browser at once; an installed side starts with setup never", async () => {
    const onCheckSide = vi.fn(async () => chk("running"));
    const a = await withSides(sides(), { onCheckSide });
    await click(kind("WSL"));
    expect(input().value).toBe("/home/u/");
    expect(a.onStartSide).not.toHaveBeenCalled();
    cleanup();
    const b = await withSides(sides(), { onCheckSide: vi.fn(async () => chk("installed")) });
    await click(kind("WSL"));
    expect(b.onStartSide).toHaveBeenCalledTimes(1);
    expect(b.onStartSide).toHaveBeenCalledWith("wsl:Ubuntu", "never");
    expect(input().value).toBe("/home/u/");
    expect(q("side-install")).toBeNull();
  });

  it("a blocked side shows its reason and Check again, no Install; Check again checks again", async () => {
    const blocked = chk("blocked", { reason: "node_missing", message: "Install Node.js 22 in WSL: Ubuntu (for example nvm install 22), then check again." });
    const { onCheckSide } = await withSides(sides(), { onCheckSide: vi.fn(async () => blocked) });
    await click(kind("WSL"));
    expect(q("side-status")!.textContent).toContain("Install Node.js 22 in WSL: Ubuntu");
    expect(q("side-install")).toBeNull();
    await click(q("side-check-again"));
    expect(onCheckSide).toHaveBeenCalledTimes(2);
  });

  it("a remembered installed side starts when the dialog opens, then shows the browser", async () => {
    localStorage.clear();
    localStorage.setItem("claude-ui.side", "wsl:Ubuntu");
    const onStartSide = vi.fn(async () => {});
    const onCheckSide = vi.fn(async () => chk("installed"));
    const props = { open: true, onOpenChange: () => {}, list: sideList, onPick: async () => {}, sides: sides(), onStartSide, onCheckSide };
    const { mount } = await import("svelte");
    mount((await import("./open-project.svelte")).default, { target: document.body, props: props as never });
    await settle();
    expect(onCheckSide).toHaveBeenCalledWith("wsl:Ubuntu");
    expect(onStartSide).toHaveBeenCalledWith("wsl:Ubuntu", "never");
    expect(input().value).toBe("/home/u/");
  });

  it("the arrow keys move the focus between the kinds without choosing one", async () => {
    await withSides([...sides(), S("docker:a", "Docker: a")]);
    kind("Windows").focus();
    await key(kind("Windows"), "ArrowRight");
    expect(document.activeElement).toBe(kind("WSL"));
    expect(checked()).toEqual(["Windows"]);
    await key(kind("WSL"), "End");
    expect(document.activeElement).toBe(kind("Docker"));
    await key(kind("Docker"), "ArrowRight");
    expect(document.activeElement).toBe(kind("Windows"));
  });

  it("a typed path picks its side: /home goes to WSL, C:\\ back to Windows", async () => {
    await withSides(sides("ready"));
    await type("/home/u/");
    expect(checked()).toEqual(["WSL"]);
    expect(input().value).toBe("/home/u/");
    await type("C:\\Users");
    expect(checked()).toEqual(["Windows"]);
  });

  it("Docker asks which container first and sets nothing up until one is picked; the filter narrows, Enter picks", async () => {
    const names = ["cui-nologin", "cui-node", "other"];
    const { props, onStartSide } = await withSides([S("local", "Linux"), ...names.map((n) => S(`docker:${n}`, `Docker: ${n}`))]);
    await click(kind("Docker"));
    const filter = q<HTMLInputElement>("container-filter")!;
    const containers = () => [...document.querySelectorAll('[data-testid="container-row"]')].map((r) => r.textContent!.trim());
    expect(containers()).toEqual(names);
    expect(q("folder-input")).toBeNull();
    expect(document.activeElement).toBe(filter);
    await typeInto(filter, "no");
    expect(containers()).toEqual(["cui-nologin", "cui-node"]);
    await typeInto(filter, "zzz");
    expect(document.body.textContent).toContain("No running container matches");
    await typeInto(filter, "NO");
    await key(filter, "ArrowDown");
    await key(filter, "Enter");
    expect(onStartSide).not.toHaveBeenCalled();
    expect(input().value).toBe("/home/u/");
    expect(q("side-target")!.textContent).toContain("cui-node");
    await click(q("open-folder"));
    expect(props.onPick).toHaveBeenCalledWith("/home/u", "docker:cui-node");
  });

  it("a container that is not set up is only checked when picked; Install sets it up, then it browses", async () => {
    const { onStartSide, onCheckSide } = await withSides([S("local", "Linux"), S("docker:a", "Docker: a", "off"), S("docker:b", "Docker: b")]);
    await click(kind("Docker"));
    const rowEls = () => [...document.querySelectorAll<HTMLElement>('[data-testid="container-row"]')];
    expect(rowEls().map((r) => r.textContent!.replace(/\s+/g, " ").trim())).toEqual(["b", "a Not set up"]);
    await click(rowEls()[1]!);
    expect(onCheckSide).toHaveBeenCalledWith("docker:a");
    expect(onStartSide).not.toHaveBeenCalled();
    await click(q("side-install"));
    expect(onStartSide).toHaveBeenCalledWith("docker:a", "needed");
    expect(input().value).toBe("/home/u/");
  });

  it("the Docker chip shows with a status hint when the engine is down and no container is listed", async () => {
    await withSides([S("local", "Linux")], { docker: "down" });
    await click(kind("Docker"));
    expect(q("docker-hint")).not.toBeNull();
  });
});

describe("New project and Clone repository", () => {
  it("clone: the name follows the URL until it is edited; progress and Cancel show while it runs, then the refusal is shown", async () => {
    let progress!: (p: { line: string; percent?: number }) => void;
    let fail!: (e: Error) => void;
    const onClone = vi.fn((_a: unknown, onProgress: typeof progress) => new Promise<unknown>((_res, rej) => ((progress = onProgress), (fail = rej))));
    const onCancelClone = vi.fn(async () => {});
    await render({ mode: "clone", onClone, onCancelClone });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Clone repository");
    await typeInto(q<HTMLInputElement>("clone-url"), "https://github.com/o/my-repo.git");
    expect(q<HTMLInputElement>("project-name")!.value).toBe("my-repo");
    await typeInto(q<HTMLInputElement>("project-name"), "mine");
    await typeInto(q<HTMLInputElement>("clone-url"), "https://github.com/o/other.git");
    expect(q<HTMLInputElement>("project-name")!.value).toBe("mine");
    await click(q("project-submit"));
    expect(onClone.mock.calls[0]![0]).toMatchObject({ parent: "/home/u", url: "https://github.com/o/other.git", name: "mine" });
    progress({ line: "Receiving objects:  42% (4/9)", percent: 42 });
    await settle();
    expect(q("clone-progress")!.textContent).toContain("Receiving objects");
    expect(q("project-submit")).toBeNull();
    await click(q("clone-cancel"));
    expect(onCancelClone).toHaveBeenCalledWith(expect.objectContaining({ parent: "/home/u", id: expect.any(String) }));
    fail(Object.assign(new Error("Permission denied (publickey)."), { code: "auth_failed" }));
    await settle();
    expect(q("project-error")!.textContent).toBe("Permission denied (publickey).");
    expect(q("project-submit")).not.toBeNull();
  });

  it("new project: Create sends the parent, the name and the git init choice; Enter in the browser goes into a folder and picks nothing", async () => {
    const onCreate = vi.fn(async () => {});
    const onPick = vi.fn(async () => {});
    await render({ mode: "new", onCreate, onPick });
    expect(q<HTMLButtonElement>("project-submit")!.disabled).toBe(true);
    await typeInto(q<HTMLInputElement>("project-name"), "app");
    expect(q("project-target")!.textContent).toContain("/home/u/app");
    await click(q("project-git-init"));
    await click(q("project-submit"));
    expect(onCreate).toHaveBeenCalledWith({ parent: "/home/u", name: "app", gitInit: false });
    await press("Enter");
    expect(onPick).not.toHaveBeenCalled();
  });
});
