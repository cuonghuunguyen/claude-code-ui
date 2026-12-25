# Desktop app: manual checklist

The app brings its own Chromium, so the web UI needs no check per system. The smoke test (`packages/desktop/smoke`) covers attach, session, tab keys, links, popup, second launch, Quit, crash and update. A CI runner cannot check these; do it with an installed build and note the system.

1. **Install.** The installer runs after the steps for unsigned builds (`docs/desktop-release.md`).
2. **IME.** Type `chào` with Telex (`chaof`) in the prompt box: Enter while the word is underlined does not send. Japanese: `nihon`, Space converts, Enter confirms, a second Enter sends.
3. **Clipboard.** Copy buttons, Cmd/Ctrl+C and V in the prompt box and the terminal, paste from another app.
4. **Drag and drop.** A file from the file manager onto the prompt box is attached.
5. **Tray and close.** The close button hides the window and the app keeps running; Open in the tray shows it again; Quit ends it. macOS: a click on the Dock icon shows it.
6. **Links.** An external link opens the default browser. macOS: `open "claude-ui://session/<id>"` opens the session in the installed app.
7. **Update question.** With an older installed version, the dialog offers the update; Later keeps the version, Install and restart installs it.
8. **Notifications.** With the window unfocused, one notification appears for a finished turn (the daemon's own; the app has none yet).
