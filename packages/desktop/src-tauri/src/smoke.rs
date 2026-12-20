//! Hooks for the desktop smoke test (packages/desktop/smoke); compiled only with the Cargo feature `webdriver`, never in a release.

use std::path::PathBuf;
use std::time::Duration;

use tauri::AppHandle;

/// `CLAUDE_UI_SMOKE_QUIT_FILE=<path>`: when the file exists, the app quits the way the tray menu's Quit does (`daemon::quit`: the daemon it owns
/// ends, an attached one keeps running). The native tray menu cannot be clicked by a test; this is the same code path.
pub fn watch_quit_file(app: AppHandle) {
    let Some(path) = std::env::var_os("CLAUDE_UI_SMOKE_QUIT_FILE").map(PathBuf::from) else { return };
    std::thread::spawn(move || loop {
        if path.exists() {
            crate::sidecar::mark("smoke: quit requested");
            crate::daemon::quit(&app);
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    });
}

/// A test window is brought to the front and focused once: a webview in a window that is not visible pauses its animations (a closing dialog
/// never leaves the DOM, which blocks the page's shortcuts), and CI runners and a developer's desktop do not always raise a launched window.
pub fn raise_main(app: &AppHandle) {
    crate::windows::show_main(app);
}
