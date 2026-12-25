# Desktop app release

How the installers of the desktop app (`packages/desktop`, Electron) are built and published, how installed apps update, and what the owner does to turn on code signing. Workflow: `.github/workflows/desktop-release.yml`.

Today the builds are **not signed with a purchased certificate**: macOS gets an ad-hoc signature, Windows gets none. The workflow signs by itself as soon as the secrets below exist.

## What a release contains

| System | Installer | Update bundle |
|---|---|---|
| macOS (`arm64`, `x64`) | `Claude-UI_<version>_<arch>.dmg` | `Claude-UI_<version>_<arch>.app.tar.gz` |
| Windows (x64) | `Claude-UI_<version>_x64-setup.exe` | the same file |
| Linux (x64) | `.AppImage` and `.deb` | the `.AppImage` |

Plus `latest.json`, the manifest the app reads (URL and signature of the update bundle per platform). The `.deb` does not update itself.

## Cut a release

1. The version is the one of `packages/claude-ui/package.json`, on `main`.
2. Check the installers without a release first: Actions > Desktop release > Run workflow, `build_only` on.
3. Push the tag; it must be `desktop-v<version>`: `git tag desktop-v1.12.0 && git push origin desktop-v1.12.0`.
4. The workflow creates a **draft** release with every installer and `latest.json`. Nothing is public yet.
5. Test an installer, edit the notes, then **Publish release** with "Set as the latest release" unticked (the repository's latest release stays the npm package). The job `update manifest` copies `latest.json` to the release `desktop-electron-latest`, the address installed apps read: **publishing is the moment installed apps are offered the update**.
6. To withdraw an update: `gh release upload desktop-electron-latest <older latest.json> --clobber`.

`desktop-latest` is the address of the Tauri builds (up to 1.11.1). They cannot install an Electron build, so nothing is published there any more: their users uninstall the old app and install the new one once.

## The update key

Installed apps accept an update only when it is signed with the **updater key** as exactly the offered version. The public key is in `packages/desktop/scripts/build.mjs`; the private key and its password are the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (the names, the key and the signing tool `tauri signer` are from the Tauri builds; the format is minisign). The owner keeps a copy outside the repository.

- If the private key is lost or replaced, no installed app accepts an update again: users must install the new build by hand.
- This key is not an Apple or Windows certificate and costs nothing.

## Unsigned builds: what users see

- **macOS.** Drag the app to Applications. Double-click shows "Apple could not verify Claude UI is free of malware": right-click the app > **Open** > **Open**, or System Settings > Privacy & Security > **Open Anyway**. Once only; updates do not ask again. The app removes the quarantine flag from its own files on every start, else Gatekeeper blocks `pty.node`. Started from the DMG or Downloads it runs from a read-only copy and asks to be moved.
- **Windows.** SmartScreen shows "Windows protected your PC": **More info** > **Run anyway**.
- **Linux.** `chmod +x Claude-UI_*.AppImage`, then run it, or `sudo apt install ./Claude-UI_*.deb`.

## Turn on macOS signing and notarization

Needs the Apple Developer Program.

1. developer.apple.com > Certificates > **+** > **Developer ID Application**; install the certificate, export it from Keychain Access as `certificate.p12` with a password.
2. appstoreconnect.apple.com > Users and Access > Integrations > App Store Connect API > **Generate API Key** (access Developer). Note the Issuer ID and the Key ID, download the `.p8`.
3. Repository secrets:

   | Secret | Value |
   |---|---|
   | `APPLE_CERTIFICATE` | the `.p12` as base64 |
   | `APPLE_CERTIFICATE_PASSWORD` | its password |
   | `APPLE_API_ISSUER`, `APPLE_API_KEY` | the Issuer ID, the Key ID |
   | `APPLE_API_KEY_P8` | the content of the `.p8` file |

Without the three `APPLE_API_*` secrets the build is signed but not notarized and Gatekeeper still warns. Not tried yet: check the first signed build with `spctl --assess --type execute --verbose=2 "Claude UI.app"`.

## Turn on Windows signing

Repository secrets `WINDOWS_CERTIFICATE` (the `.pfx` as base64) and `WINDOWS_CERTIFICATE_PASSWORD`; electron-builder signs the app and the setup program. A certificate in a cloud HSM needs electron-builder's cloud signing options in `scripts/package.mjs` instead. Not tried yet.

## Check an update by hand

`packages/desktop/smoke` does it on the three systems in CI. By hand: `CLAUDE_UI_UPDATE_KEY=<public key> CLAUDE_UI_UPDATE_URL=<address of latest.json> CLAUDE_UI_DESKTOP_VERSION=<version> npm run package -w @claude-ui/desktop`, once per version; see `smoke/build.mjs`.
