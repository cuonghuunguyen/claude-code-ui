// @module-tag contract
import { expect, it } from "vitest";
// @ts-expect-error plain ES module without types
import { manifest, pick } from "../scripts/release-assets.mjs";

const mac = ["dmg/Claude UI_1.10.0_aarch64.dmg", "macos/Claude UI.app.tar.gz", "macos/Claude UI.app.tar.gz.sig", "macos/Claude UI.app/Contents/Info.plist"];

it("names the updater bundle of each macOS architecture apart and keeps the DMG", () => {
  const arm = pick("aarch64-apple-darwin", "1.10.0", mac);
  const intel = pick("x86_64-apple-darwin", "1.10.0", mac);
  expect(arm.map((p: { to: string }) => p.to)).toEqual(["Claude-UI_1.10.0_aarch64.dmg", "Claude-UI_1.10.0_aarch64.app.tar.gz"]);
  expect(intel.find((p: { keys: string[] }) => p.keys.length).to).toBe("Claude-UI_1.10.0_x64.app.tar.gz");
});

it("picks the installers and the one bundle the updater installs on Linux and Windows", () => {
  const linux = pick("x86_64-unknown-linux-gnu", "1.10.0", ["appimage/Claude UI_1.10.0_amd64.AppImage", "deb/Claude UI_1.10.0_amd64.deb", "appimage/Claude UI.AppDir/AppRun", "appimage/tools/linuxdeploy-07333c6-x86_64.AppImage"]);
  expect(linux.map((p: { to: string; keys: string[] }) => [p.to, p.keys])).toEqual([
    ["Claude-UI_1.10.0_amd64.AppImage", ["linux-x86_64"]],
    ["Claude-UI_1.10.0_amd64.deb", []],
  ]);
  const win = pick("x86_64-pc-windows-msvc", "1.10.0", ["msi/Claude UI_1.10.0_x64_en-US.msi", "nsis/Claude UI_1.10.0_x64-setup.exe"]);
  // An app installed from the MSI is updated with the MSI, one from the setup program with the setup program.
  expect(win.map((p: { to: string; keys: string[] }) => [p.to, p.keys])).toEqual([
    ["Claude-UI_1.10.0_x64_en-US.msi", ["windows-x86_64-msi"]],
    ["Claude-UI_1.10.0_x64-setup.exe", ["windows-x86_64", "windows-x86_64-nsis"]],
  ]);
});

it("writes the static manifest of the updater with a signed url per platform", () => {
  const m = manifest({
    version: "1.10.0",
    tag: "desktop-v1.10.0",
    repo: "o/r",
    pubDate: "2026-01-01T00:00:00.000Z",
    platforms: [
      { platform: "linux-x86_64", file: "Claude-UI_1.10.0_amd64.AppImage", signature: "sigA" },
      { platform: "darwin-aarch64", file: "Claude-UI_1.10.0_aarch64.app.tar.gz", signature: "sigB" },
    ],
  });
  expect(m.version).toBe("1.10.0");
  expect(Object.keys(m.platforms)).toEqual(["darwin-aarch64", "linux-x86_64"]);
  expect(m.platforms["darwin-aarch64"]).toEqual({ signature: "sigB", url: "https://github.com/o/r/releases/download/desktop-v1.10.0/Claude-UI_1.10.0_aarch64.app.tar.gz" });
});

it("refuses a manifest without a signature or without a platform", () => {
  expect(() => manifest({ version: "1", tag: "t", repo: "o/r", platforms: [{ platform: "linux-x86_64", file: "a", signature: "" }] })).toThrow(/no signature/);
  expect(() => manifest({ version: "1", tag: "t", repo: "o/r", platforms: [] })).toThrow(/no updater bundle/);
});
