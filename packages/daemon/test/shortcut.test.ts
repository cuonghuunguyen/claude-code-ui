// @module-tag user-visible
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createShortcut, desktopEntry, icns, ico, macApp, shQuote, shortcutPath, windowsScript } from "../src/shortcut.ts";

const png = Buffer.from("89504e470d0a1a0a00112233", "hex");

describe("icon containers", () => {
  it("icns wraps a PNG in one ic09 entry", () => {
    const b = icns(png);
    expect(b.toString("latin1", 0, 4)).toBe("icns");
    expect(b.readUInt32BE(4)).toBe(b.length);
    expect(b.toString("latin1", 8, 12)).toBe("ic09");
    expect(b.readUInt32BE(12)).toBe(8 + png.length);
    expect(b.subarray(16).equals(png)).toBe(true);
  });
  it("ico wraps a PNG in one entry", () => {
    const b = ico(png, 192);
    expect([b.readUInt16LE(2), b.readUInt16LE(4), b[6], b[7]]).toEqual([1, 1, 192, 192]);
    expect(b.readUInt32LE(14)).toBe(png.length);
    expect(b.readUInt32LE(18)).toBe(22);
    expect(b.subarray(22).equals(png)).toBe(true);
    expect(ico(png, 256)[6]).toBe(0);
  });
});

describe("generators", () => {
  it("macOS app", () => {
    const files = macApp("/bin/zsh");
    const get = (p: string) => files.find((f) => f.path === p)!;
    const plist = get("Contents/Info.plist").content;
    expect(plist).toMatch(/<key>CFBundleExecutable<\/key>\s*<string>claude-ui<\/string>/);
    expect(plist).toMatch(/<key>CFBundleIconFile<\/key>\s*<string>icon<\/string>/);
    const exe = get("Contents/MacOS/claude-ui");
    expect(exe.mode).toBe(0o755);
    expect(exe.content.startsWith("#!/bin/sh")).toBe(true);
    expect(exe.content).toContain("'/bin/zsh' -ilc 'claude-ui open'");
    expect(exe.content).toContain("open -a Terminal");
    expect(get("Contents/Resources/start.command").mode).toBe(0o755);
    expect(get("Contents/Resources/start.command").content).toContain("exec claude-ui");
    expect(files.some((f) => f.content.includes(process.execPath))).toBe(false);
  });
  it("macOS app quotes a shell with a quote", () => {
    expect(shQuote("/opt/it's/zsh")).toBe("'/opt/it'\\''s/zsh'");
    expect(macApp("/opt/it's/zsh")[1]!.content).toContain("'/opt/it'\\''s/zsh' -ilc");
  });
  it("Linux desktop entry", () => {
    expect(desktopEntry("/bin/bash", "/c/claude-ui.png")).toBe(
      `[Desktop Entry]\nType=Application\nName=Claude UI\nComment=Start Claude UI, or open it when it runs\nExec="/bin/bash" -ilc "claude-ui open >/dev/null 2>&1 || exec claude-ui"\nIcon=/c/claude-ui.png\nTerminal=true\nCategories=Development;\nX-ClaudeUI-Shortcut=claude-ui-launcher-shortcut\n`,
    );
  });
  it("Linux Exec escapes reserved characters", () => {
    // $ gets a backslash (quoting), then every backslash doubles (string value); % doubles.
    expect(desktopEntry("/x/$a b%", "i")).toContain(`Exec="/x/\\\\$a b%%" -ilc`);
  });
  it("Windows script", () => {
    const s = windowsScript({ lnk: "C:\\U\\O'Brien\\Claude UI.lnk", comspec: "C:\\Windows\\system32\\cmd.exe", icon: "C:\\c\\claude-ui.ico", cwd: "C:\\U" });
    for (const part of ["CreateShortcut('C:\\U\\O''Brien\\Claude UI.lnk')", "TargetPath = 'C:\\Windows\\system32\\cmd.exe'", "Arguments = '/c call claude-ui open >nul 2>&1 || claude-ui'", "IconLocation = 'C:\\c\\claude-ui.ico,0'", "$s.Save()", "(claude-ui-launcher-shortcut)"]) expect(s).toContain(part);
  });
  it("empty start command: the output is the one without a command (GH-1355)", () => {
    expect(macApp("/bin/zsh", "")).toEqual(macApp("/bin/zsh"));
    expect(desktopEntry("/bin/zsh", "i", "")).toBe(desktopEntry("/bin/zsh", "i"));
    const o = { lnk: "l", comspec: "c", icon: "i", cwd: "w" };
    expect(windowsScript({ ...o, command: "" })).toBe(windowsScript(o));
  });
  it("Windows: a custom command stands last, unchanged (GH-1355)", () => {
    const s = windowsScript({ lnk: "l", comspec: "c", icon: "i", cwd: "w", command: `set "A=%B%" & x \\ ^ it's ’q’` });
    expect(s).toContain(`$s.Arguments = '/c call claude-ui open >nul 2>&1 && exit & set "CLAUDE_UI_OPEN_RUNNING=1"& set "A=%B%" & x \\ ^ it''s ’’q’’'\n`);
  });
  // The quoting, run for real: a fake login shell records what it gets. `claude-ui open` there fails (nothing runs) unless `open-ok` exists.
  it.skipIf(process.platform === "win32")("a custom command reaches the login shell unchanged (macOS, Linux) (GH-1355)", () => {
    const dir = mkdtempSync(join(tmpdir(), "shortcut-sh-"));
    const out = join(dir, "got");
    const shell = join(dir, "it's a shell");
    writeFileSync(shell, `#!/bin/sh\n[ "$2" = 'claude-ui open || exit 3' ] && { [ -e ${shQuote(join(dir, "open-ok"))} ]; exit; }\nprintf '%s\\0' "$@" "$CLAUDE_UI_OPEN_RUNNING" > ${shQuote(out)}\n`);
    chmodSync(shell, 0o755);
    /** The argv of an Exec line: the string value's escapes, then the quoting, then %%. */
    const argv = (entry: string) => {
      const value = /^Exec=(.*)$/m.exec(entry)![1]!.replace(/\\\\/g, "\\");
      return [...value.matchAll(/"((?:\\.|[^"\\])*)"|(\S+)/g)].map((m) => (m[1]?.replace(/\\(.)/g, "$1") ?? m[2]!).replaceAll("%%", "%"));
    };
    // `|| exit 3`: a shell execs its last command in place and would not give the terminal back to the outer /bin/sh (Ctrl-C lost).
    expect(desktopEntry("/bin/zsh", "i", "x")).toContain("claude-ui open || exit 3");
    const got = () => readFileSync(out, "utf8").split("\0").slice(0, -1);
    const runners = {
      macos: (command: string) => execFileSync("/bin/sh", ["-c", macApp(shell, command).find((f) => f.path.endsWith("start.command"))!.content]),
      linux: (command: string) => {
        const [file, ...args] = argv(desktopEntry(shell, "i", command));
        execFileSync(file!, args);
      },
    };
    for (const [os, start] of Object.entries(runners)) {
      for (const command of [`FOO='a b' x "it's" $HOME 100% %U a&b c\\d \\\\ "q" \`t\``, "~/bin/start.sh", "a & b || c # d"]) {
        start(command);
        expect(got(), `${os}: ${command}`).toEqual(["-ilc", command, "1"]);
      }
    }
    writeFileSync(join(dir, "open-ok"), "");
    rmSync(out);
    runners.linux("x");
    expect(existsSync(out), "a running claude-ui is opened, the command does not run").toBe(false);
  });
  it("shortcutPath per OS and override", () => {
    expect(shortcutPath("darwin", {}, "/h")).toBe("/h/Applications/Claude UI.app");
    expect(shortcutPath("linux", {}, "/h")).toBe("/h/.local/share/applications/claude-ui.desktop");
    expect(shortcutPath("linux", { XDG_DATA_HOME: "/x" }, "/h")).toBe("/x/applications/claude-ui.desktop");
    expect(shortcutPath("win32", { APPDATA: "C:\\A" }, "C:\\h")).toBe("C:\\A\\Microsoft\\Windows\\Start Menu\\Programs\\Claude UI.lnk");
    expect(shortcutPath("linux", { CLAUDE_UI_SHORTCUT_DIR: "/s" }, "/h")).toBe("/s/claude-ui.desktop");
    expect(shortcutPath("freebsd", {}, "/h")).toBeUndefined();
  });
});

describe("createShortcut", () => {
  const setup = (platform: NodeJS.Platform, exec?: (f: string, a: string[]) => Promise<void>, command?: () => string) => {
    const root = mkdtempSync(join(tmpdir(), "shortcut-"));
    const webRoot = join(root, "web");
    mkdirSync(webRoot);
    for (const n of ["icon-512.png", "icon-192.png"]) writeFileSync(join(webRoot, n), png);
    const dir = join(root, "entries");
    const configDir = join(root, "config");
    return { dir, configDir, shortcut: createShortcut({ platform, env: { CLAUDE_UI_SHORTCUT_DIR: dir }, home: root, configDir, webRoot, shell: "/bin/zsh", exec, command })! };
  };
  it("creates and removes the macOS app", async () => {
    const { dir, shortcut } = setup("darwin");
    expect(shortcut.installed()).toBe(false);
    expect(await shortcut.set(true)).toBe(true);
    const app = join(dir, "Claude UI.app");
    expect(shortcut.path).toBe(app);
    expect(existsSync(join(app, "Contents/Resources/icon.icns"))).toBe(true);
    if (process.platform !== "win32") expect(statSync(join(app, "Contents/MacOS/claude-ui")).mode & 0o111).not.toBe(0);
    expect(await shortcut.set(false)).toBe(false);
    expect(existsSync(app)).toBe(false);
  });
  it("creates, replaces (our own entry) and removes the Linux entry and icon", async () => {
    const { dir, configDir, shortcut } = setup("linux");
    expect(await shortcut.set(true)).toBe(true);
    expect(await shortcut.set(true)).toBe(true);
    expect(readFileSync(join(dir, "claude-ui.desktop"), "utf8")).toContain("X-ClaudeUI-Shortcut=");
    expect(readFileSync(join(dir, "claude-ui.desktop"), "utf8")).toContain(`Icon=${join(configDir, "claude-ui.png")}`);
    expect(existsSync(join(configDir, "claude-ui.png"))).toBe(true);
    expect(await shortcut.set(false)).toBe(false);
    expect(existsSync(join(configDir, "claude-ui.png"))).toBe(false);
  });
  it("each write uses the saved start command of that moment (GH-1355)", async () => {
    let command = "npx claude-code-ui";
    const { dir, shortcut } = setup("darwin", undefined, () => command);
    const start = () => readFileSync(join(dir, "Claude UI.app/Contents/Resources/start.command"), "utf8");
    await shortcut.set(true);
    expect(start()).toContain("'npx claude-code-ui'");
    command = "~/bin/start.sh";
    await shortcut.set(true);
    expect(start()).toContain("'~/bin/start.sh'");
  });
  it("Windows runs PowerShell with the encoded script", async () => {
    const calls: [string, string[]][] = [];
    const { configDir, shortcut } = setup("win32", async (f, a) => void calls.push([f, a]));
    await shortcut.set(true);
    expect(calls).toHaveLength(1);
    const [file, args] = calls[0]!;
    expect(file).toBe("powershell.exe");
    expect(args.slice(0, 3)).toEqual(["-NoProfile", "-NonInteractive", "-EncodedCommand"]);
    expect(Buffer.from(args[3]!, "base64").toString("utf16le")).toContain("CreateShortcut");
    expect(existsSync(join(configDir, "claude-ui.ico"))).toBe(true);
    await shortcut.set(false);
    expect(existsSync(join(configDir, "claude-ui.ico"))).toBe(false);
  });
  it("a foreign entry at the path survives remove and create, with a clear error", async () => {
    // win32 paths use backslashes: on another host the entry cannot be created there (the guard code is the same for all three).
    const platforms: NodeJS.Platform[] = process.platform === "win32" ? ["linux", "darwin", "win32"] : ["linux", "darwin"];
    for (const platform of platforms) {
      const { dir, shortcut } = setup(platform, undefined, () => "x");
      const path = join(dir, ({ linux: "claude-ui.desktop", win32: "Claude UI.lnk", darwin: "Claude UI.app" } as Record<string, string>)[platform]!);
      mkdirSync(path.endsWith(".app") ? join(path, "Contents") : dir, { recursive: true });
      const file = path.endsWith(".app") ? join(path, "Contents/Info.plist") : path;
      writeFileSync(file, "the user's own");
      expect(shortcut.installed()).toBe(false); // a foreign entry is not ours: the switch shows off
      await expect(shortcut.set(false)).rejects.toThrow(/not made by claude-ui/);
      await expect(shortcut.set(true)).rejects.toThrow(/not made by claude-ui/);
      expect(readFileSync(file, "utf8")).toBe("the user's own");
    }
  });
});
