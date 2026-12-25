// @module-tag contract
import { expect, it } from "vitest";
// @ts-expect-error plain ES module without types
import { bundleOf, manifest } from "../scripts/release-assets.mjs";
import { offerIn } from "../src/update-feed.ts";

it("picks the one file an installed app updates itself with", () => {
  expect(bundleOf(["Claude-UI_1.12.0_arm64.dmg", "Claude-UI_1.12.0_arm64.dmg.blockmap", "Claude-UI_1.12.0_arm64.app.tar.gz", "mac-arm64"])).toBe("Claude-UI_1.12.0_arm64.app.tar.gz");
  expect(bundleOf(["Claude-UI_1.12.0_amd64.deb", "Claude-UI_1.12.0_x86_64.AppImage", "linux-unpacked"])).toBe("Claude-UI_1.12.0_x86_64.AppImage");
  expect(bundleOf(["Claude-UI_1.12.0_x64-setup.exe", "Claude-UI_1.12.0_x64-setup.exe.blockmap", "win-unpacked"])).toBe("Claude-UI_1.12.0_x64-setup.exe");
  expect(() => bundleOf(["Claude-UI_1.12.0_amd64.deb"])).toThrow(/found none/);
});

it("writes the manifest the app reads, and refuses one without a signature or a platform", () => {
  const m = manifest({ version: "1.12.0", tag: "desktop-v1.12.0", repo: "o/r", platforms: [{ platform: "windows-x86_64", file: "Claude-UI_1.12.0_x64-setup.exe", signature: "s" }] });
  expect(offerIn(m, "1.11.1", "windows-x86_64")).toEqual({ version: "1.12.0", notes: "", signature: "s", url: "https://github.com/o/r/releases/download/desktop-v1.12.0/Claude-UI_1.12.0_x64-setup.exe" });
  expect(() => manifest({ version: "1", tag: "t", repo: "o/r", platforms: [{ platform: "linux-x86_64", file: "a", signature: "" }] })).toThrow(/no signature/);
  expect(() => manifest({ version: "1", tag: "t", repo: "o/r", platforms: [] })).toThrow(/no update bundle/);
});
