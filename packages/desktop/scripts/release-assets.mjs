// Release assets of the desktop app (docs/desktop-release.md), run by .github/workflows/desktop-release.yml. No dependencies: only Node.js.
//   node release-assets.mjs collect <target triple> <bundle dir> <out dir> <version>
//       Copies the installers and updater bundles Tauri built into <out dir> under names that are the same on every system (no spaces, the architecture in
//       every name), and writes updater-<platform>.json (platform key of latest.json, file, signature) for the bundle the updater installs.
//   node release-assets.mjs manifest <assets dir> <version> <tag> <repo> [notes file]
//       Prints latest.json (the static manifest of the Tauri updater) from every updater-*.json below <assets dir>.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Rust target triple -> the platform key of the updater manifest and the architecture name used in file names.
export const TARGETS = {
  "aarch64-apple-darwin": { platform: "darwin-aarch64", arch: "aarch64" },
  "x86_64-apple-darwin": { platform: "darwin-x86_64", arch: "x64" },
  "x86_64-unknown-linux-gnu": { platform: "linux-x86_64", arch: "x86_64" },
  "x86_64-pc-windows-msvc": { platform: "windows-x86_64", arch: "x64" },
};

const clean = (name) => name.replace(/\s+/g, "-");

/**
 * What to publish from the bundle folder of one target. `files` are paths relative to that folder (forward slashes).
 * Returns [{ from, to, keys }]: `keys` are the platform keys of latest.json the file is the updater bundle for (its `.sig` is read next to it); empty: an installer only.
 * The updater looks for `<os>-<arch>-<installer>` first and then `<os>-<arch>`: an app installed from the MSI must get the MSI, not the NSIS setup program.
 */
export function pick(triple, version, files) {
  const t = TARGETS[triple];
  if (!t) throw new Error(`release-assets: no desktop release for the target ${triple}`);
  const out = [];
  const add = (from, to, keys = []) => out.push({ from, to: clean(to), keys });
  // Only the files directly in a bundle folder: the AppImage folder also holds the build tools (appimage/tools/linuxdeploy-*.AppImage).
  for (const f of files.filter((f) => f.split("/").length === 2)) {
    const name = basename(f);
    if (triple.endsWith("apple-darwin")) {
      if (f.startsWith("dmg/") && name.endsWith(".dmg")) add(f, name);
      // Tauri names the updater bundle after the app only: both architectures would collide.
      if (f.startsWith("macos/") && name.endsWith(".app.tar.gz")) add(f, `Claude UI_${version}_${t.arch}.app.tar.gz`, [t.platform]);
    } else if (triple.endsWith("linux-gnu")) {
      if (f.startsWith("appimage/") && name.endsWith(".AppImage")) add(f, name, [t.platform]);
      if (f.startsWith("deb/") && name.endsWith(".deb")) add(f, name);
    } else {
      if (f.startsWith("msi/") && name.endsWith(".msi")) add(f, name, [`${t.platform}-msi`]);
      if (f.startsWith("nsis/") && name.endsWith("-setup.exe")) add(f, name, [t.platform, `${t.platform}-nsis`]);
    }
  }
  return out;
}

/** The static manifest the updater plugin reads. It validates every platform entry before it compares versions: each one needs `url` and `signature`. */
export function manifest({ version, tag, repo, notes = "", pubDate = new Date().toISOString(), platforms }) {
  if (platforms.length === 0) throw new Error("release-assets: no updater bundle found");
  const entries = {};
  for (const p of platforms) {
    if (!p.signature) throw new Error(`release-assets: ${p.file} has no signature`);
    entries[p.platform] = { signature: p.signature, url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(p.file)}` };
  }
  return { version, notes, pub_date: pubDate, platforms: Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))) };
}

function walk(dir, base = dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p).split("\\").join("/")];
  });
}

function main(argv) {
  const [cmd, ...a] = argv;
  if (cmd === "collect") {
    const [triple, bundle, outDir, version] = a;
    if (!version) throw new Error("usage: collect <target triple> <bundle dir> <out dir> <version>");
    mkdirSync(outDir, { recursive: true });
    const picked = pick(triple, version, walk(bundle));
    if (!picked.some((p) => p.keys.length)) throw new Error(`release-assets: no updater bundle in ${bundle}`);
    for (const p of picked) {
      copyFileSync(join(bundle, p.from), join(outDir, p.to));
      const sig = join(bundle, `${p.from}.sig`);
      if (!existsSync(sig)) {
        if (p.keys.length) throw new Error(`release-assets: ${p.from} has no .sig: set TAURI_SIGNING_PRIVATE_KEY`);
        continue;
      }
      copyFileSync(sig, join(outDir, `${p.to}.sig`));
      for (const key of p.keys) writeFileSync(join(outDir, `updater-${key}.json`), JSON.stringify({ platform: key, file: p.to, signature: readFileSync(sig, "utf8").trim() }));
    }
    console.log(`release-assets: ${picked.map((p) => p.to).join(", ")}`);
  } else if (cmd === "manifest") {
    const [dir, version, tag, repo, notesFile] = a;
    if (!repo) throw new Error("usage: manifest <assets dir> <version> <tag> <repo> [notes file]");
    const platforms = walk(dir)
      .filter((f) => /(^|\/)updater-[^/]+\.json$/.test(f))
      .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
    const notes = notesFile && existsSync(notesFile) ? readFileSync(notesFile, "utf8").trim() : "";
    process.stdout.write(`${JSON.stringify(manifest({ version, tag, repo, notes, platforms }), null, 2)}\n`);
  } else {
    throw new Error("usage: release-assets.mjs collect|manifest ...");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
