# Desktop app: webview checklist

The desktop app shows the daemon's web UI in the webview of the OS: WKWebView (macOS), WebView2 (Windows), WebKitGTK (Linux). This page lists what is checked on each, how, and what the owner checks by hand.

Status per row: **auto** = the WebdriverIO spec `packages/desktop/smoke/test/webviews.e2e.ts` asserts it and takes a screenshot; **manual** = a person checks it (list below). A difference between the webviews is fixed in the web app with a feature check (never a user-agent check) or in the shell config.

## Run it

- CI: Actions › Desktop › Run workflow, tick `webviews`, on the branch. Each system uploads the artifact `webviews-<os>` with `<row>-<platform>.png` (`darwin`, `linux`, `win32`).
- Local: build the app (`npm run tauri -w @claude-ui/desktop -- build --debug --no-bundle --features webdriver`), then `SMOKE_SPECS=test/webviews.e2e.ts node packages/desktop/smoke/run.mjs --only smoke` (the window must be visible: a hidden WKWebView pauses animation frames, the terminal then draws nothing).

## Rows

| # | Row | Status | Asserted by the spec | Screenshot |
|---|---|---|---|---|
| 01 | Terminal (xterm): Ctrl+\` opens it, a command prints its output, the window resizes | auto | output text appears in the xterm rows after `echo` | `01-terminal` |
| 02 | Code editor (CodeMirror): file opens, typing works, find panel opens | auto | typed text is in the editor, `.cm-search` shows | `02-editor` |
| 03 | Diff view (`@pierre/diffs`): Changes pane lists the modified file and shows its hunk | auto | a hunk control is shown | `03-diff` |
| 04 | Markdown preview: KaTeX math and a Mermaid diagram render | auto | `.katex` and the Mermaid `svg` exist | `04-markdown-math-mermaid-visualize` |
| 05 | Visualize frame (sandboxed iframe loaded from the daemon) | auto | the frame has `/visualize` as source and a height | same screenshot as 04 |
| 06 | Shortcuts: Cmd/Ctrl+K palette, Cmd/Ctrl+P Quick open, Cmd/Ctrl+W closes a tab (Ctrl+\` is row 01) | auto | each opens or closes its UI | `06-palette` |
| 11 | Fonts, scrolling, virtualized list: fonts load, a long file scrolls and renders the lines in view | auto | `document.fonts` has loaded faces, scroll position moves, a middle line is rendered | `11-scroll-fonts` |
| 12 | Popup window (a link with `target=_blank` to a page of the daemon) | manual on all three. The step in `smoke.e2e.ts` is off (`SMOKE_POPUP=1` runs it): in CI neither a script click nor the driver's click opened a popup on WebView2 or WebKitGTK, with no error in the app log; whether a real click does is the check | a second window with the daemon's origin | none |
| 13 | Artifact preview pane (sandboxed iframe of a published artifact): renders and its links open in the default browser | manual (the visualize frame of row 05 uses the same sandbox) | | |
| 07 | IME: Vietnamese (Telex) and Japanese in the composer; Enter during a composition does not send | manual | | |
| 08 | Clipboard: the copy buttons, Cmd/Ctrl+C and V in the composer and the terminal, paste from another app | manual | | |
| 09 | Drag and drop a file from Finder / Explorer / Files into the composer | manual | | |
| 10 | Native notification when the window is not focused and a turn finishes or needs input | manual | | |
| | Tray menu (Show, Quit), the OS close button hides the window, Dock / taskbar | manual | | |

Each system's result for the auto rows is the CI artifact of the dispatched run; the table in `development-docs/GH-1300/implementer-notes.md` of the ticket records pass/fail per cell for the last run.

## Manual checklist (Windows and Linux, and macOS where marked)

Use a bundled build or the debug binary with a real daemon. One line per check; note the system and the result.

1. **IME (07)**: focus the composer. Type `chào` with Telex (`chaof`): the accent composes, Enter while the composition is underlined does not send. Switch to Japanese: type `nihon`, Space converts, Enter confirms the candidate and only a second Enter sends.
2. **Clipboard (08)**: click a copy button on a code block or message, paste into another app. Copy text from another app, paste into the composer with Ctrl/Cmd+V. In the terminal: select text, Ctrl/Cmd+C copies (Ctrl+C without a selection interrupts), Ctrl/Cmd+V pastes (Linux: Ctrl+Shift+C/V as in other terminals).
3. **Drag and drop (09)**: drag a file from the file manager onto the composer: it is attached; drag a folder or an image: same. (Windows: the shell does not take the drop itself, `disable_drag_drop_handler`.)
4. **Notifications (10)**: the app has no native notification of its own yet (planned, not built): a finished turn is announced by the daemon's fallback (macOS "Script Editor", Windows "PowerShell", Linux `notify-send`), with no click target. Check that, with the window unfocused, one notification appears for a finished turn (not two) and note how it looks on each system.
5. **Tray and close (tray row)**: the tray icon shows; its menu has Show and Quit; the OS close button hides the window and the app keeps running; Show brings it back; Quit stops only a daemon the app started.
6. **Popup (12, macOS)**: pane menu › Popup opens a window; an external link opens the default browser, the app window stays on the daemon's page.
