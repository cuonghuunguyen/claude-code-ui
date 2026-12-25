// Release assets of the desktop app (docs/desktop-release.md), run by .github/workflows/desktop-release.yml.
//   node release-assets.mjs collect <platform>-<arch> <package dir> <out dir> <version>
//       Copies the installers and the update bundle of scripts/package.mjs to <out dir>, signs the bundle with the updater key
//       (TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD) and writes updater-<platform>.json (platform key of latest.json, file, signature).
//   node release-assets.mjs manifest <assets dir> <version> <tag> <repo>
//       Prints latest.json, the manifest the app reads (src/update-feed.ts), from every updater-*.json in <assets dir>.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { platformKey } from "../src/update-feed.ts";

const INSTALLER = /^Claude-UI_.*\.(dmg|deb|AppImage|exe|app\.tar\.gz)$/;
/** The file an installed app downloads as its update: the packed app (macOS), the AppImage, the setup program. */
export function bundleOf(files) {
  const found = files.filter((f) => INSTALLER.test(f) && /\.(app\.tar\.gz|AppImage|exe)$/.test(f));
  if (found.length !== 1) throw new Error(`release-assets: expected one update bundle, found ${found.join(", ") || "none"}`);
  return found[0];
}

/** The signing tool of the updater key: the key was made by it and is encrypted in its format. Nothing else of Tauri is used. */
export function tauriSigner(args, env = {}) {
  // From the lockfile, never downloaded here: it gets the private key.
  const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
  execFileSync(process.execPath, [cli, "signer", ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "inherit"] });
}
/** Signs `file` as `version` (the app refuses a signature for another version) and returns the signature. */
export function signFile(file, version, { key, password }) {
  tauriSigner(["sign", "--app-version", version, resolve(file)], { TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password });
  return readFileSync(`${file}.sig`, "utf8").trim();
}

export function manifest({ version, tag, repo, pubDate = new Date().toISOString(), platforms }) {
  if (platforms.length === 0) throw new Error("release-assets: no update bundle found");
  for (const p of platforms) if (!p.signature) throw new Error(`release-assets: ${p.file} has no signature`);
  const entry = (p) => [p.platform, { signature: p.signature, url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(p.file)}` }];
  return { version, notes: "", pub_date: pubDate, platforms: Object.fromEntries(platforms.map(entry).sort(([a], [b]) => a.localeCompare(b))) };
}

function main([cmd, ...a]) {
  if (cmd === "collect" && a.length === 4) {
    const [target, dir, out, version] = a;
    const { TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password } = process.env;
    if (!key || !password) throw new Error("release-assets: TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD are not set");
    mkdirSync(out, { recursive: true });
    const files = readdirSync(dir).filter((f) => INSTALLER.test(f));
    for (const f of files) copyFileSync(join(dir, f), join(out, f));
    const file = bundleOf(files);
    const platform = platformKey(...target.split("-"));
    writeFileSync(join(out, `updater-${platform}.json`), JSON.stringify({ platform, file, signature: signFile(join(out, file), version, { key, password }) }));
    console.log(`release-assets: ${files.join(", ")}`);
  } else if (cmd === "manifest" && a.length === 4) {
    const [dir, version, tag, repo] = a;
    const platforms = readdirSync(dir).filter((f) => /^updater-.+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
    process.stdout.write(`${JSON.stringify(manifest({ version, tag, repo, platforms }), null, 2)}\n`);
  } else throw new Error("usage: release-assets.mjs collect <target> <package dir> <out dir> <version> | manifest <assets dir> <version> <tag> <repo>");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
