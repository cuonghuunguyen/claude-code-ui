// Builds the installers with electron-builder: node scripts/package.mjs [<platform>-<arch>] [--dir]. `--dir`: only the unpacked app.
// The version is the one of packages/claude-ui (CLAUDE_UI_DESKTOP_VERSION overrides it to test an update by hand).
import { build, Arch, Platform } from "electron-builder";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--")) ?? `${process.platform}-${process.arch}`;
const [os, arch] = target.split("-");
const npm = JSON.parse(readFileSync(join(root, "../claude-ui/package.json"), "utf8"));
const version = process.env.CLAUDE_UI_DESKTOP_VERSION || npm.version;
const run = (...a) => execFileSync(process.execPath, a, { cwd: root, stdio: "inherit" });
run("scripts/stage.mjs", target);
run("scripts/build.mjs");
const mac = os === "darwin";
// Without an Apple certificate (CSC_LINK) the app gets an ad-hoc signature: Apple silicon runs no unsigned code.
const signed = !!process.env.CSC_LINK;
const entitlements = join(root, "assets", "entitlements.plist");
const files = await build({
  projectDir: root,
  publish: "never",
  targets: { darwin: Platform.MAC, linux: Platform.LINUX, win32: Platform.WINDOWS }[os].createTarget(args.includes("--dir") ? "dir" : { darwin: ["dmg"], linux: ["AppImage", "deb"], win32: ["nsis"] }[os], Arch[arch]),
  config: {
    appId: "app.cuonghuunguyen.claudecodeui",
    productName: "Claude UI",
    // The .deb needs a homepage; desktopName ties the windows to the .desktop entry of the Linux packages.
    extraMetadata: { version, name: "claude-ui-desktop", main: "dist/main.js", description: npm.description, homepage: npm.homepage, license: npm.license, author: "cuonghuunguyen", desktopName: "claude-ui-desktop.desktop" },
    directories: { output: join("out", target), buildResources: "assets" },
    files: ["dist/**", "ui/**", "assets/icon.png", "assets/128x128.png", "package.json", "!node_modules/**"],
    extraResources: [{ from: "stage/daemon", to: "daemon" }, { from: "stage/daemon/node_modules", to: "daemon/node_modules" }, { from: "stage/node", to: "node" }],
    artifactName: "Claude-UI_${version}_${arch}.${ext}",
    npmRebuild: false,
    protocols: [{ name: "Claude UI", schemes: ["claude-ui"] }],
    // The app is no general Node.js or debugger for other programs of the user.
    electronFuses: { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true, enableEmbeddedAsarIntegrityValidation: true },
    // The bundled Node.js is built for macOS 13.5.
    mac: { minimumSystemVersion: "13.5", icon: "assets/icon.icns", category: "public.app-category.developer-tools", identity: signed ? undefined : "-", hardenedRuntime: true, entitlements, entitlementsInherit: entitlements, notarize: signed && !!process.env.APPLE_API_KEY, gatekeeperAssess: false },
    win: { icon: "assets/icon.ico" },
    nsis: { oneClick: true, perMachine: false, artifactName: "Claude-UI_${version}_${arch}-setup.${ext}" },
    linux: { icon: "assets/icon.png", category: "Development", maintainer: "cuonghuunguyen", synopsis: "Claude UI", executableName: "claude-ui-desktop" },
  },
});
if (mac) {
  // The updater's bundle: the signed app as .tar.gz (tar keeps the links and modes of the frameworks).
  const app = join(root, "out", target, arch === "arm64" ? "mac-arm64" : "mac", "Claude UI.app");
  if (!existsSync(app)) throw new Error(`package: ${app} is missing`);
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
  if (!args.includes("--dir")) execFileSync("tar", ["-czf", join(root, "out", target, `Claude-UI_${version}_${arch}.app.tar.gz`), "-C", dirname(app), basename(app)], { env: { ...process.env, COPYFILE_DISABLE: "1" }, stdio: "inherit" });
}
console.log(files.join("\n"));
