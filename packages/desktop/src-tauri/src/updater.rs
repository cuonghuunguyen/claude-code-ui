//! App updates (docs/desktop-release.md): the Tauri updater reads `latest.json` of the newest desktop release on GitHub and checks the signature of the
//! bundle against the public key in tauri.conf.json. A check runs shortly after start and from the tray item "Check for updates". The user is asked before
//! anything is downloaded and installed; the daemon this app started is stopped (the Quit path) before the install, and the app restarts afterwards.
//! A failed check at start is only logged: it never blocks the start or shows anything.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

/// The first check waits this long so it never competes with the start of the daemon.
const START_DELAY: Duration = Duration::from_secs(10);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Trigger {
    /// After the app started: silent unless an update exists.
    Start,
    /// The tray item: always answers.
    Menu,
}

/// What a check found.
#[derive(Debug, PartialEq)]
pub enum Check {
    Available,
    UpToDate,
    Failed,
}

/// What the user is shown after a check.
#[derive(Debug, PartialEq)]
pub enum Reaction {
    /// Ask whether to download and install.
    Ask,
    /// A notice with this text.
    Tell(&'static str),
    /// Nothing.
    Quiet,
}

pub fn reaction(trigger: Trigger, check: &Check) -> Reaction {
    match (check, trigger) {
        (Check::Available, _) => Reaction::Ask,
        (Check::UpToDate, Trigger::Menu) => Reaction::Tell("Claude UI is up to date."),
        (Check::Failed, Trigger::Menu) => Reaction::Tell("Claude UI could not check for updates. Check your internet connection and try again later."),
        (Check::UpToDate | Check::Failed, Trigger::Start) => Reaction::Quiet,
    }
}

/// Whether this installation can replace itself. A Linux .deb belongs to the package manager: only the AppImage updates itself
/// (the updater swaps the file named by `$APPIMAGE`). A build for development (`tauri dev`, the smoke test) never updates.
pub fn supported(os: &str, appimage: bool, dev_build: bool) -> bool {
    !dev_build && (os != "linux" || appimage)
}

fn here_supported() -> bool {
    supported(std::env::consts::OS, std::env::var_os("APPIMAGE").is_some(), cfg!(debug_assertions) || cfg!(feature = "webdriver"))
}

/// At most one check or update at a time: a second request (the menu while the start check asks) is dropped.
#[derive(Default)]
pub struct Busy(AtomicBool);

pub struct Turn<'a>(&'a AtomicBool);

impl Busy {
    pub fn begin(&self) -> Option<Turn<'_>> {
        (!self.0.swap(true, Ordering::SeqCst)).then_some(Turn(&self.0))
    }
}

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

static BUSY: Busy = Busy(AtomicBool::new(false));

/// The check that runs after the app started.
pub fn check_at_start(app: &AppHandle) {
    if !here_supported() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(START_DELAY);
        run(&app, Trigger::Start);
    });
}

/// The tray item "Check for updates".
pub fn check_from_menu(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if here_supported() {
            run(&app, Trigger::Menu);
        } else {
            notice(&app, "Updates", "This installation is updated by your package manager, or it is a development build. Only the AppImage updates itself.");
        }
    });
}

fn notice(app: &AppHandle, title: &str, text: &str) {
    app.dialog().message(text).title(title).kind(MessageDialogKind::Info).blocking_show();
}

fn run(app: &AppHandle, trigger: Trigger) {
    let Some(_turn) = BUSY.begin() else { return };
    let found = tauri::async_runtime::block_on(async { app.updater()?.check().await });
    let check = match &found {
        Ok(Some(_)) => Check::Available,
        Ok(None) => Check::UpToDate,
        Err(e) => {
            eprintln!("claude-ui: update check failed: {e}");
            crate::sidecar::mark(&format!("update check failed: {e}"));
            Check::Failed
        }
    };
    match reaction(trigger, &check) {
        Reaction::Quiet => {}
        Reaction::Tell(text) => notice(app, "Claude UI updates", text),
        Reaction::Ask => {
            if let Ok(Some(update)) = found {
                offer(app, update);
            }
        }
    }
}

fn offer(app: &AppHandle, update: tauri_plugin_updater::Update) {
    let mut text = format!("Claude UI {} is available (you have {}).", update.version, update.current_version);
    if let Some(body) = update.body.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
        let short: String = body.chars().take(600).collect();
        text.push_str(&format!("\n\n{short}"));
    }
    text.push_str("\n\nInstall it now? Claude UI restarts afterwards; the daemon it started is stopped first.");
    let yes = app
        .dialog()
        .message(text)
        .title("Claude UI update")
        .buttons(MessageDialogButtons::OkCancelCustom("Install and restart".into(), "Later".into()))
        .blocking_show();
    if !yes {
        return;
    }
    // The download runs while the daemon keeps working; only the install needs it gone.
    let bytes = match tauri::async_runtime::block_on(update.download(|_, _| {}, || {})) {
        Ok(bytes) => bytes,
        Err(e) => return failed(app, &e.to_string()),
    };
    crate::sidecar::mark("update downloaded, stopping the daemon");
    if !crate::daemon::stop_owned(app) {
        // A Quit is already running: it ends the app, the update waits for the next start.
        return;
    }
    // Windows: the installer ends this process. macOS, Linux: the app is replaced in place, then restarted.
    match update.install(bytes) {
        Ok(()) => app.restart(),
        Err(e) => {
            eprintln!("claude-ui: update install failed: {e}");
            notice(app, "Claude UI update", &format!("The update could not be installed: {e}\n\nClaude UI restarts with the version you have."));
            app.restart()
        }
    }
}

fn failed(app: &AppHandle, error: &str) {
    eprintln!("claude-ui: update download failed: {error}");
    notice(app, "Claude UI update", &format!("The update could not be downloaded: {error}"));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_start_check_is_silent_unless_an_update_exists() {
        assert_eq!(reaction(Trigger::Start, &Check::UpToDate), Reaction::Quiet);
        assert_eq!(reaction(Trigger::Start, &Check::Failed), Reaction::Quiet);
        assert_eq!(reaction(Trigger::Start, &Check::Available), Reaction::Ask);
    }

    #[test]
    fn the_menu_check_always_answers() {
        assert_eq!(reaction(Trigger::Menu, &Check::Available), Reaction::Ask);
        assert!(matches!(reaction(Trigger::Menu, &Check::UpToDate), Reaction::Tell(t) if t.contains("up to date")));
        assert!(matches!(reaction(Trigger::Menu, &Check::Failed), Reaction::Tell(t) if t.contains("could not check")));
    }

    #[test]
    fn only_an_appimage_updates_itself_on_linux() {
        assert!(supported("macos", false, false));
        assert!(supported("windows", false, false));
        assert!(supported("linux", true, false));
        assert!(!supported("linux", false, false));
        assert!(!supported("macos", false, true));
    }

    #[test]
    fn a_second_check_waits_for_the_running_one() {
        let busy = Busy::default();
        let first = busy.begin();
        assert!(first.is_some());
        assert!(busy.begin().is_none());
        drop(first);
        assert!(busy.begin().is_some());
    }
}
