// @module-tag user-visible
import { spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DaemonKeeper, pidAlive, type Found } from "../src/daemon.ts";
import { replaceable, swapApp } from "../src/install.ts";
import { classify, fragmentFor } from "../src/links.ts";
import { askShell, fallbackEnv, parseEnv, withoutStripped, type Env } from "../src/shell-env.ts";
import { canUpdate, checkUpdate, newer, offerIn, platformKey } from "../src/update-feed.ts";

const posix = process.platform !== "win32";
const tmp = () => mkdtempSync(join(tmpdir(), "desktop-"));

describe("links", () => {
  const O = "http://127.0.0.1:4280";
  it("only the daemon's page, blank popups and the page's own content stay in the app", () => {
    const kinds = { [`${O}/popup#x?y=1`]: "daemon", "about:blank": "blank", "about:srcdoc": "inline", "blob:http://127.0.0.1:4280/1-2": "inline", "https://example.com/a": "external", "http://127.0.0.1:9999/": "external", "http://localhost:4280/": "external", "http://127.0.0.1:4280@example.com/": "external", "mailto:a@example.com": "external", "file:///etc/passwd": "deny", "javascript:alert(1)": "deny", "smb://x/y": "deny", "": "deny" };
    for (const [url, kind] of Object.entries(kinds)) expect(classify(url, O), url).toBe(kind);
    expect(classify(`${O}/`, undefined)).toBe("external");
  });

  it.runIf(posix)("a claude-ui:// link opens a session, a folder or a file; anything else is ignored", () => {
    const frag = (l: string) => fragmentFor(l, (p) => (p.endsWith("missing") ? undefined : p.endsWith("dir")));
    expect(frag("claude-ui://session/abc-123_X")).toBe("#abc-123_X");
    expect(frag("claude-ui://open?path=/work/my%20dir")).toBe("#open-folder=%2Fwork%2Fmy%20dir");
    expect(frag("claude-ui://open?path=/work/a.ts")).toBe("#open-file=%2Fwork%2Fa.ts");
    for (const bad of ["claude-ui://session/..%2Fx", "claude-ui://session/a/b", `claude-ui://session/${"a".repeat(101)}`, "claude-ui://session/", "claude-ui://open?path=/work/missing", "claude-ui://open?path=rel", "claude-ui://open", "claude-ui://delete/x", "https://session/abc", "x"]) expect(frag(bad), bad).toBeUndefined();
  });
});

describe("the daemon's environment", () => {
  it("is what follows the last marker of the login shell, without the variables that would change the daemon", () => {
    const env = parseEnv("motd\n\0__CUI_ENV__\0PATH=/x\0EQ=a=b\0MULTI=1\n2\0EMPTY=\0PORT=1\0NODE_OPTIONS=--x\0ELECTRON_RUN_AS_NODE=1\0")!;
    expect(withoutStripped(env)).toEqual({ PATH: "/x", EQ: "a=b", MULTI: "1\n2", EMPTY: "" });
    expect(parseEnv("PATH=/x\0")).toBeUndefined();
    expect(fallbackEnv({ PATH: "/a" }).PATH).toMatch(/^\/a:\/opt\/homebrew\/bin:/);
  });

  it.runIf(posix)("a login shell that hangs is given up at the timeout", async () => {
    const shell = join(tmp(), "shell");
    writeFileSync(shell, "#!/bin/sh\nsleep 30\n");
    chmodSync(shell, 0o755);
    await expect(askShell(shell, 300, {})).rejects.toThrow(/did not answer/);
  });
});

describe("the app's own daemon", () => {
  /** What the app sees of a daemon: a listening port in daemon.json. The boot script starts one after `ms` and reports its pid. */
  const listen = "require('net').createServer().listen(0,'127.0.0.1',function(){const f=require('fs'),d=process.argv[1];f.writeFileSync(d+'/daemon.json',JSON.stringify({port:this.address().port,pid:process.pid,version:'1.0.0',startedAt:new Date().toISOString()}))})";
  const keep = (own: boolean) => {
    const dir = tmp();
    writeFileSync(join(dir, "token"), "t");
    const boot = join(dir, "boot.cjs");
    writeFileSync(boot, own ? `const c=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(listen)},${JSON.stringify(dir)}]);console.log('CLAUDE_UI_DESKTOP pid='+c.pid);process.stdin.on('end',()=>{c.kill();process.exit()}).resume();process.on('SIGTERM',()=>{c.kill();process.exit()})` : "console.log('CLAUDE_UI_DESKTOP phase=download');setTimeout(()=>{},60000)");
    let connected!: (f: Found) => void;
    const found = new Promise<Found>((r) => (connected = r));
    const keeper = new DaemonKeeper({ dir, env: process.env as Env, node: process.execPath, boot, status: () => {}, connected });
    void keeper.run();
    return { dir, keeper, found };
  };

  it("Quit never stops a daemon the user started while the app was still downloading", async () => {
    const { dir, keeper, found } = keep(false);
    const user = spawn(process.execPath, ["-e", listen, dir], { stdio: "ignore" });
    expect((await found).pid).toBe(user.pid);
    await keeper.stop();
    expect(pidAlive(user.pid!)).toBe(true);
    user.kill();
  });

  it("Quit stops the daemon the app started", async () => {
    const { keeper, found } = keep(true);
    const { pid } = await found;
    await keeper.stop();
    expect(pidAlive(pid)).toBe(false);
  });
});

/** A minisign key and signer in the format of `tauri signer`. */
function signer() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const id = Buffer.from("12345678");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  return {
    key: b64(`untrusted comment: key\n${Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64")}\n`),
    sign: (data: Buffer, version: string) => {
      const sig = sign(null, createHash("blake2b512").update(data).digest(), privateKey);
      const comment = `timestamp:1\tfile:x\tversion:${version}`;
      return b64(`untrusted comment: s\n${Buffer.concat([Buffer.from("ED"), id, sig]).toString("base64")}\ntrusted comment: ${comment}\n${sign(null, Buffer.concat([sig, Buffer.from(comment)]), privateKey).toString("base64")}\n`);
    },
  };
}

describe("updates", () => {
  const data = Buffer.from("the new app");
  const { key, sign } = signer();
  const offer = (version: string, signature: string) => ({ version, notes: "", url: "https://example.com/x", signature });

  it("offers only a newer release for this system", () => {
    const manifest = { version: "1.12.0", notes: "n", platforms: { "darwin-aarch64": { url: "u", signature: "s" } } };
    expect(offerIn(manifest, "1.11.1", platformKey("darwin", "arm64"))).toEqual({ version: "1.12.0", notes: "n", url: "u", signature: "s" });
    expect(offerIn(manifest, "1.12.0", "darwin-aarch64")).toBeUndefined();
    expect(() => offerIn(manifest, "1.0.0", platformKey("win32", "x64"))).toThrow("windows-x86_64");
    expect([newer("1.10.0", "1.9.9"), newer("1.9.9", "1.10.0"), newer("2.0.0", "1.99.99"), newer("1.0.0-beta", "0.1.0")]).toEqual([true, false, true, false]);
    expect([canUpdate("darwin", true, undefined), canUpdate("linux", true, undefined), canUpdate("linux", true, "/x.AppImage"), canUpdate("win32", false, undefined)]).toEqual([true, false, true, false]);
  });

  it("installs only what the updater key signed as that version", () => {
    checkUpdate(data, offer("1.12.0", sign(data, "1.12.0")), key);
    expect(() => checkUpdate(Buffer.from("tampered"), offer("1.12.0", sign(data, "1.12.0")), key)).toThrow(/does not match/);
    expect(() => checkUpdate(data, offer("1.12.0", sign(data, "1.10.0")), key)).toThrow(/signed as version 1.10.0/);
    expect(() => checkUpdate(data, offer("1.12.0", signer().sign(data, "1.12.0")), key)).toThrow(/does not match/);
    expect(() => checkUpdate(data, offer("1.12.0", ""), key)).toThrow(/no valid signature/);
    const forged = Buffer.from(Buffer.from(sign(data, "1.10.0"), "base64").toString().replace("version:1.10.0", "version:1.12.0")).toString("base64");
    expect(() => checkUpdate(data, offer("1.12.0", forged), key)).toThrow(/comment/);
  });

  it.runIf(posix && process.getuid?.() !== 0)("an app this user may not replace is found before the download", () => {
    const dir = tmp();
    const app = join(dir, "x.AppImage");
    writeFileSync(app, "");
    expect(replaceable(app)).toBe(true);
    chmodSync(dir, 0o555);
    expect(replaceable(app)).toBe(false);
    chmodSync(dir, 0o755);
  });

  it.runIf(process.platform === "darwin")("macOS: swaps the app for the update; a wrong update leaves the old app and no leftovers", async () => {
    const make = (dir: string, version: string) => {
      const contents = join(dir, "Claude UI.app", "Contents");
      mkdirSync(join(contents, "MacOS"), { recursive: true });
      writeFileSync(join(contents, "MacOS", "x"), "#!/bin/sh\n", { mode: 0o755 });
      writeFileSync(join(contents, "Info.plist"), `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>app.test</string><key>CFBundleExecutable</key><string>x</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
      expect(spawnSync("codesign", ["--force", "--sign", "-", join(dir, "Claude UI.app")]).status).toBe(0);
      return join(dir, "Claude UI.app");
    };
    const build = tmp();
    make(build, "1.12.0");
    const file = join(build, "u.tgz");
    spawnSync("tar", ["-czf", file, "-C", build, "Claude UI.app"]);
    const apps = tmp();
    const bundle = make(apps, "1.11.1");
    const version = () => /String<\/key><string>([\d.]+)/.exec(readFileSync(join(bundle, "Contents", "Info.plist"), "utf8"))![1];
    await expect(swapApp(bundle, readFileSync(file), "1.13.0")).rejects.toThrow(/another version/);
    await expect(swapApp(bundle, Buffer.from("not an archive"), "1.12.0")).rejects.toThrow();
    expect(version()).toBe("1.11.1");
    await swapApp(bundle, readFileSync(file), "1.12.0");
    expect(version()).toBe("1.12.0");
    expect(readdirSync(apps)).toEqual(["Claude UI.app"]);
    expect(existsSync(bundle)).toBe(true);
  });
});
