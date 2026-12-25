// Builds what smoke.mjs runs: this version and the next patch version of the app, the second signed as an update with a throwaway key.
// Output: packages/desktop/out/smoke/{old,new}/ and latest.json. Test builds (CLAUDE_UI_DESKTOP_SMOKE): never publish them.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { platformKey } from "../src/update-feed.ts";
import { bundleOf, signFile, tauriSigner } from "../scripts/release-assets.mjs";
import { FEED, here } from "./lib.mjs";

const root = join(here, "..");
const out = join(root, "out", "smoke");
const keyDir = mkdtempSync(join(tmpdir(), "claude-ui-key-"));
const password = "smoke";
tauriSigner(["generate", "--ci", "-w", join(keyDir, "key"), "-p", password]);
const target = `${process.platform}-${process.arch}`;
const [a, b, c] = JSON.parse(readFileSync(join(root, "../claude-ui/package.json"), "utf8")).version.split(".").map(Number);
for (const [dir, version] of [["old", `${a}.${b}.${c}`], ["new", `${a}.${b}.${c + 1}`]]) {
  const env = { ...process.env, CLAUDE_UI_DESKTOP_SMOKE: "1", CLAUDE_UI_DESKTOP_VERSION: version, CLAUDE_UI_UPDATE_KEY: readFileSync(join(keyDir, "key.pub"), "utf8").trim(), CLAUDE_UI_UPDATE_URL: `${FEED}/latest.json` };
  if (dir === "new") env.CLAUDE_UI_STAGE_SKIP_BUILD = "1";
  execFileSync(process.execPath, ["scripts/package.mjs", target], { cwd: root, env, stdio: "inherit" });
  const built = join(root, "out", target);
  const file = bundleOf(readdirSync(built).filter((f) => f.includes(`_${version}_`)));
  mkdirSync(join(out, dir), { recursive: true });
  cpSync(join(built, file), join(out, dir, file));
  if (dir === "new") {
    const signature = signFile(join(out, dir, file), version, { key: readFileSync(join(keyDir, "key"), "utf8"), password });
    writeFileSync(join(out, "latest.json"), JSON.stringify({ version, notes: "", platforms: { [platformKey(process.platform, process.arch)]: { url: `${FEED}/${file}`, signature } } }));
  }
  console.log(`smoke: built ${version}`);
}
