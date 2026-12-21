# Desktop app release

How the installers of the desktop app (`packages/desktop`, Tauri 2) are built and published, how installed apps update, and what the owner does to turn on code signing. Workflow: `.github/workflows/desktop-release.yml`.

Today the builds are **not signed with a purchased certificate**: macOS gets an ad-hoc signature, Windows gets none. The workflow signs by itself as soon as the secrets of [Turn on macOS signing](#turn-on-macos-signing-and-notarization) and [Turn on Windows signing](#turn-on-windows-signing) exist; nothing else changes.

## What a release contains

| System | Installer | Updater bundle (`.sig` next to it) |
|---|---|---|
| macOS (Apple silicon `aarch64`, Intel `x64`) | `Claude-UI_<version>_<arch>.dmg` | `Claude-UI_<version>_<arch>.app.tar.gz` |
| Windows (x64) | `.msi` and the NSIS `-setup.exe` | the `-setup.exe` |
| Linux (x86_64) | `.AppImage` and `.deb` | the `.AppImage` |

Plus `latest.json`, the manifest the updater reads (one entry per platform: URL and signature of the updater bundle). The Linux `.deb` does not update itself (the package manager does); only the AppImage does.

## Cut a release

1. The version is the one of `packages/claude-ui/package.json` (the release step of the repository bumps it; the desktop app has no version of its own). It is on `main`.
2. Check the installers without a release first: Actions > Desktop release > Run workflow on the branch, `build_only` on. The three jobs build and keep their files as workflow artifacts (`desktop-linux`, `desktop-macos`, `desktop-windows`).
3. Push the tag. It must be `desktop-v<version>`; the workflow stops when it differs from the version in `package.json`:

   ```sh
   git tag desktop-v1.10.0 && git push origin desktop-v1.10.0
   ```

4. The workflow builds the three systems and creates a **draft** release `desktop-v<version>` with every installer, every `.sig` and `latest.json`. Nothing is public yet.
5. Open the draft, test an installer (on macOS: open the DMG, start the app), edit the notes, then **Publish release**. The job `update manifest` runs and copies `latest.json` to the release `desktop-latest` (created on the first run, a prerelease, never "latest"). That file is the address installed apps read, so **publishing is the moment installed apps are offered the update**. Leave "Set as the latest release" unticked: the repository's latest release stays the npm package.
6. A release that must not be offered: do not publish it, or delete it and run `gh release upload desktop-latest <older latest.json> --clobber`.

Why `desktop-latest`: the repository's "latest release" is the npm package (`v*`), so `releases/latest/download/latest.json` would point at the wrong release.

## The update key

Installed apps accept an update only when its bundle is signed with the **updater key**. The public key is in `packages/desktop/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`); the private key and its password are the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The owner keeps a copy outside the repository (`~/.tauri/claude-ui-updater.key` and `.password` on the machine that generated it).

- This key is not an Apple or Windows certificate and costs nothing.
- If the private key is lost or replaced, no installed app accepts an update again: users must install the new build by hand. Keep the backup.
- A new key: `npm exec -w @claude-ui/desktop -- tauri signer generate -w <file> -p <password>`, then put the public key into `tauri.conf.json` and the two secrets into the repository. Only builds made with the new public key trust the new private key.

## Unsigned builds: what users see

Until the certificates exist the first start needs one extra step.

- **macOS.** The DMG opens. After dragging the app to Applications, double-click shows "Apple could not verify Claude UI is free of malware". Right-click (or Control-click) the app > **Open** > **Open**. Once only. The alternative: System Settings > Privacy & Security > **Open Anyway**. The ad-hoc signature lets Apple silicon run the app and keeps the update flow working; it does not remove the warning. A file downloaded by an update does not get the quarantine flag, so updates never ask again. The DMG gives every file of the app the quarantine flag and "Open" clears the check for the app only: `desktop-boot.js` removes the flag from the app and from the runtime copy of node-pty on every start, else Gatekeeper blocks `pty.node` and the daemon exits. An app started from the DMG or Downloads runs translocated (a read-only copy); the loader then asks to move it to Applications.
- **Windows.** SmartScreen shows "Windows protected your PC": **More info** > **Run anyway**. The warning is the same for the MSI and the setup program. It fades by itself only with reputation, which a signed build with an EV certificate gets at once.
- **Linux.** No warning. AppImage: `chmod +x Claude-UI_*.AppImage`, then run it. `.deb`: `sudo apt install ./Claude-UI_*.deb`.

## Turn on macOS signing and notarization

Needs the Apple Developer Program (paid membership of the owner or an organisation). With these secrets the macOS build is signed with the Developer ID, runs with the hardened runtime and is notarized and stapled, so the DMG opens without a Gatekeeper warning. The Node.js sidecar and the native files of `node-pty` get the hardened runtime and the entitlements of `packages/desktop/src-tauri/Entitlements.plist` (JIT, executable memory, no library validation: Node.js needs them). The `claude` binary the app downloads on first start belongs to Anthropic and is not part of the bundle.

1. **Certificate.** developer.apple.com > Certificates, Identifiers & Profiles > Certificates > **+** > **Developer ID Application**. Upload a certificate signing request (Keychain Access > Certificate Assistant > Request a Certificate from a Certificate Authority; save to disk). Download the `.cer` and double-click it: it goes into the login keychain.
2. **Export.** Keychain Access > My Certificates > right-click "Developer ID Application: …" > Export > `certificate.p12`, with a password you choose.
3. **Identity name.** `security find-identity -v -p codesigning` prints a line like `"Developer ID Application: Your Name (ABCDE12345)"`. The text in quotes is the identity.
4. **API key for notarization.** appstoreconnect.apple.com > Users and Access > Integrations > App Store Connect API > Team Keys > **Generate API Key**, access **Developer**. Note the **Issuer ID** (above the table) and the **Key ID**. Download the `AuthKey_<Key ID>.p8` (once only).
5. **Secrets** (repository `cuonghuunguyen/claude-code-ui`; Settings > Secrets and variables > Actions, or `gh secret set`):

   | Secret | Value |
   |---|---|
   | `APPLE_CERTIFICATE` | the `.p12` as base64: `base64 -i certificate.p12 \| gh secret set APPLE_CERTIFICATE` |
   | `APPLE_CERTIFICATE_PASSWORD` | the password of step 2 |
   | `APPLE_SIGNING_IDENTITY` | the identity of step 3, without the quotes |
   | `APPLE_API_ISSUER` | the Issuer ID of step 4 |
   | `APPLE_API_KEY` | the Key ID of step 4 |
   | `APPLE_API_KEY_P8` | the content of the `.p8` file: `gh secret set APPLE_API_KEY_P8 < AuthKey_<Key ID>.p8` (the workflow writes it to a temporary file and sets `APPLE_API_KEY_PATH`) |

6. Run the workflow with `build_only` on. The job `build (macos)` prints "Signing with identity" and checks the result: `codesign --verify --deep --strict`, the entitlements of the sidecar, `xcrun stapler validate` and `spctl --assess` on the app. Download `desktop-macos`, open the DMG on another Mac: no warning.

Without `APPLE_API_ISSUER`, `APPLE_API_KEY` and `APPLE_API_KEY_P8` the build is signed but not notarized (a warning in the log; Gatekeeper still warns). Without `APPLE_CERTIFICATE` or `APPLE_SIGNING_IDENTITY` the signature is ad-hoc.

The DMG normally comes from Tauri's own DMG step. When that step fails on a runner without a GUI session (it drives the Finder), the workflow builds the app alone and makes the DMG with `hdiutil` (`packages/desktop/scripts/dmg-fallback.sh`), signs it and notarizes it with the same secrets. A warning in the log says which path ran.

## Turn on Windows signing

The workflow imports a `.pfx` and lets Tauri sign the app and both installers with `signtool`.

1. Buy a code signing certificate. **EV** removes the SmartScreen warning at once; **OV** only after the build gained reputation. Since 2023 the certificate authorities issue the private key on a hardware token or in a cloud HSM, not as a `.pfx`. A certificate that cannot be exported as `.pfx` needs the cloud signing of the provider (for example Azure Artifact Signing) instead: set `bundle.windows.signCommand` in a `TAURI_CONFIG` of the workflow (Tauri docs, "Windows Code Signing") in place of the import step.
2. Export it as `certificate.pfx` with a password.
3. Secrets:

   | Secret | Value |
   |---|---|
   | `WINDOWS_CERTIFICATE` | the `.pfx` as base64: `base64 -i certificate.pfx \| gh secret set WINDOWS_CERTIFICATE` |
   | `WINDOWS_CERTIFICATE_PASSWORD` | its password |

4. Run the workflow with `build_only` on; download `desktop-windows`; right-click the setup program > Properties > Digital Signatures lists the certificate.

## Run it by hand

- Build only: Actions > Desktop release > Run workflow (branch, `build_only` on). Needs the two `TAURI_SIGNING_*` secrets: the updater bundles are signed in the same step.
- Locally (one system): `npm ci && npm run build -w @claude-ui/web-svelte`, then with the private key in the environment (`TAURI_SIGNING_PRIVATE_KEY` holds the content of the key file, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` the password): `npm run tauri -w @claude-ui/desktop -- build --bundles app,dmg` (macOS). Without the key `tauri build` stops at the updater signature. The Rust toolchain (`src-tauri/rust-toolchain.toml`) and the Tauri CLI (`@tauri-apps/cli`, exact version in `package.json`) are pinned; change both on purpose, in one commit.

## Check the update by hand

CI cannot do this (a native dialog, an installed app). Build two versions against a local manifest and watch the older one update itself:

1. Two release builds with a version override and a local endpoint, both signed with the updater key: `tauri build --bundles app --config '{"version":"1.10.0","plugins":{"updater":{"endpoints":["http://127.0.0.1:8099/latest.json"],"dangerousInsecureTransportProtocol":true}}}'`, then again with `1.10.1`. Do not commit that config.
2. Copy the `1.10.0` app to a scratch folder, serve a folder with `latest.json` (version `1.10.1`, the `url` of `Claude UI.app.tar.gz` of the second build and the content of its `.sig`) with any static server on port 8099.
3. Start the old app with its own `XDG_CONFIG_HOME` and `XDG_CACHE_HOME`; after 10 s the dialog offers 1.10.1. "Install and restart": the app restarts as 1.10.1 and the daemon it started is gone before the restart.
4. A bundle signed with another key (or a changed byte) is refused: the dialog reports "The update could not be downloaded" and the app stays on 1.10.0.
