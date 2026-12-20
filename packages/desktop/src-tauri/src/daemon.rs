//! Finds the running daemon of this machine, or starts the bundled one (ADR 0019): `<config>/daemon.json` (no token in it) plus `<config>/token`.
//! The main window shows the web app of that daemon, at `http://127.0.0.1:<port>/#token=<token>`
//! (the daemon binds 127.0.0.1, `localhost` may resolve to `::1` first).

use std::collections::{HashMap, VecDeque};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use serde::Deserialize;
use tauri::{AppHandle, Manager};

use crate::{shell_env, sidecar};

/// What `readDaemonFile` (packages/daemon/src/ctl/daemon-file.ts) requires; other fields (`attach`, `schema`, `exec`) are ignored.
#[derive(Debug, Deserialize, PartialEq)]
pub struct DaemonInfo {
    pub port: u16,
    pub pid: u32,
    pub version: String,
    #[serde(rename = "startedAt")]
    pub started_at: String,
}

/// State shared by the windows (navigation policy) and the deep link handler.
#[derive(Default)]
pub struct Shared {
    /// `http://127.0.0.1:<port>` of the daemon once the main window is connected.
    pub origin: Mutex<Option<String>>,
    /// Deep link fragments that arrived before the main window was connected.
    pub pending: Mutex<Vec<String>>,
    /// The daemon this app started (None: attached to another one, or none yet).
    pub owned: Mutex<Option<sidecar::Owned>>,
    /// Set by Quit: the watcher stops acting.
    pub quitting: AtomicBool,
}

pub fn read_daemon_file(dir: &Path) -> Option<DaemonInfo> {
    serde_json::from_str(&std::fs::read_to_string(dir.join("daemon.json")).ok()?).ok()
}

pub fn read_token(dir: &Path) -> Option<String> {
    let token = std::fs::read_to_string(dir.join("token")).ok()?.trim().to_string();
    (!token.is_empty()).then_some(token)
}

#[cfg(unix)]
pub fn pid_alive(pid: u32) -> bool {
    // Signal 0 only checks; EPERM: the process exists but belongs to someone else.
    unsafe { libc::kill(pid as i32, 0) == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM) }
}

#[cfg(windows)]
pub fn pid_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ACCESS_DENIED};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    const STILL_ACTIVE: u32 = 259;
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return GetLastError() == ERROR_ACCESS_DENIED;
        }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(handle, &mut code) != 0;
        CloseHandle(handle);
        ok && code == STILL_ACTIVE
    }
}

pub fn reachable(port: u16) -> bool {
    TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), Duration::from_millis(500)).is_ok()
}

pub fn origin(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
}

/// The same URL as `pairingUrl` in packages/daemon/src/token.ts.
pub fn pairing_url(port: u16, token: &str) -> String {
    format!("{}/#token={token}", origin(port))
}

/// A live daemon of this config directory: a valid file, a running pid that answers on its port, and a token.
pub fn find(dir: &Path) -> Option<(DaemonInfo, String)> {
    let info = read_daemon_file(dir)?;
    if !pid_alive(info.pid) || !reachable(info.port) {
        return None;
    }
    let token = read_token(dir)?;
    Some((info, token))
}

/// `error`: the loader shows the text as a problem.
fn set_status(app: &AppHandle, text: &str, error: bool) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.eval(format!("window.setStatus && window.setStatus({}, {error})", serde_json::to_string(text).unwrap_or_default()));
    }
}

const START_WAIT: Duration = Duration::from_secs(30);
/// While `desktop-boot.js` downloads the SDK and Claude Code (first start only).
/// The download has its own limits (15 min per file in `ensureParts`); this only stops a hung start.
const DOWNLOAD_WAIT: Duration = Duration::from_secs(20 * 60);
/// A daemon this app only attached to must be gone this long before the app starts its own.
const LOST_AFTER: Duration = Duration::from_secs(10);

/// Finds a live daemon or starts the bundled one (ADR 0019): a daemon of this config directory is attached to, whoever started it; else the bundled
/// one is started and owned. Err: a sentence for the loader.
fn acquire(app: &AppHandle, dir: &Path, env: &HashMap<String, String>) -> Result<(DaemonInfo, String), String> {
    if let Some(found) = find(dir) {
        sidecar::mark("attached to the running daemon");
        return Ok(found);
    }
    let shared = app.state::<Shared>();
    set_status(app, "Starting Claude UI…", false);
    let mut any_port = false;
    loop {
        let (tx, rx) = mpsc::channel();
        *shared.owned.lock().unwrap() = Some(sidecar::start(app, env.clone(), any_port, tx)?);
        let mut deadline = Instant::now() + START_WAIT;
        let mut tail: VecDeque<String> = VecDeque::new();
        let mut boot_error = None;
        let code = loop {
            if shared.quitting.load(Ordering::SeqCst) {
                return Err("Claude UI is quitting".into());
            }
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(sidecar::Event::Line(line)) => match sidecar::parse_line(&line) {
                    sidecar::Line::Download => {
                        set_status(app, "Downloading Claude Code (first start only)…", false);
                        deadline = Instant::now() + DOWNLOAD_WAIT;
                    }
                    sidecar::Line::Start => {
                        set_status(app, "Starting Claude UI…", false);
                        deadline = Instant::now() + START_WAIT;
                    }
                    sidecar::Line::Error(e) => boot_error = Some(e),
                    sidecar::Line::Log => {
                        if tail.len() == 20 {
                            tail.pop_front();
                        }
                        tail.push_back(line);
                    }
                },
                Ok(sidecar::Event::Exited(code)) => break code,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break None,
            }
            if let Some(found) = find(dir) {
                sidecar::mark("daemon.json seen");
                // Ours only when its parent is our wrapper; else a daemon of the user's terminal came up meanwhile (attached, not owned).
                #[cfg(unix)]
                {
                    let mut guard = shared.owned.lock().unwrap();
                    if let Some(owned) = guard.as_mut() {
                        if sidecar::parent_of(found.0.pid) == Some(owned.pid) {
                            owned.claim(found.0.pid);
                        } else if let Some(ours) = guard.take() {
                            // Not ours: our startup process only lost the race for the port; end it so it is not mistaken for the Hub later.
                            drop(guard);
                            sidecar::stop(ours);
                        }
                    }
                }
                return Ok(found);
            }
            if Instant::now() > deadline {
                if let Some(owned) = shared.owned.lock().unwrap().take() {
                    sidecar::stop(owned);
                }
                return Err(boot_error.unwrap_or_else(|| format!("Claude UI did not start in time.{}", log_hint())));
            }
        };
        drop(shared.owned.lock().unwrap().take());
        if !any_port && sidecar::port_in_use(tail.iter()) {
            sidecar::mark("the saved port is in use: starting again on a free port");
            any_port = true;
            continue;
        }
        return Err(boot_error.unwrap_or_else(|| format!("The Claude UI daemon stopped (exit code {}).{}", code.map_or("unknown".to_string(), |c| c.to_string()), log_hint())));
    }
}

fn log_hint() -> String {
    sidecar::log_path().map_or(String::new(), |p| format!(" Log: {}", p.display()))
}

/// Waits (no daemon of this app) until some daemon of this config directory is live: the user may start `claude-ui` in a terminal.
fn wait_for_attach(app: &AppHandle, dir: &Path) -> Option<(DaemonInfo, String)> {
    let shared = app.state::<Shared>();
    loop {
        if shared.quitting.load(Ordering::SeqCst) {
            return None;
        }
        if let Some(found) = find(dir) {
            return Some(found);
        }
        std::thread::sleep(Duration::from_secs(2));
    }
}

/// Keeps a daemon: attaches or starts one, navigates the main window to it once, then watches it. A lost daemon is replaced (attached daemons after
/// `LOST_AFTER`, the app's own at once, at most 3 restarts in 60 s). The page shows its own reconnect state meanwhile.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        // The login shell's environment first: its config dir (an `XDG_CONFIG_HOME` of the rc files) is the one a terminal `claude-ui` uses too.
        let env = shell_env::resolve(&|m| eprintln!("claude-ui: {m}"));
        let dir = shell_env::config_dir_of(&env);
        sidecar::set_log_dir(&dir);
        sidecar::mark(&format!("environment read, config dir {}", dir.display()));
        let shared = app.state::<Shared>();
        let mut restarts: Vec<Instant> = Vec::new();
        loop {
            let found = match acquire(&app, &dir, &env) {
                Ok(found) => found,
                Err(message) => {
                    if shared.quitting.load(Ordering::SeqCst) {
                        return;
                    }
                    sidecar::log_line(&format!("[app] {message}"));
                    set_status(&app, &format!("{message} Quit Claude UI from the menu, or start it with \"claude-ui\" in a terminal; this window connects by itself."), true);
                    match wait_for_attach(&app, &dir) {
                        Some(found) => found,
                        None => return,
                    }
                }
            };
            let (info, token) = found;
            connect(&app, info.port, &token);
            // Watch until the daemon is gone.
            let mut lost_since: Option<Instant> = None;
            loop {
                std::thread::sleep(Duration::from_secs(2));
                if shared.quitting.load(Ordering::SeqCst) {
                    return;
                }
                if find(&dir).is_some_and(|(now, _)| now.port == info.port) {
                    lost_since = None;
                    continue;
                }
                let own = shared.owned.lock().unwrap().as_ref().map(|o| o.exited());
                match own {
                    Some(true) => {
                        shared.owned.lock().unwrap().take();
                        restarts.retain(|t| t.elapsed() < Duration::from_secs(60));
                        restarts.push(Instant::now());
                        break;
                    }
                    Some(false) => {}
                    None => {
                        if lost_since.get_or_insert_with(Instant::now).elapsed() > LOST_AFTER {
                            sidecar::mark("the attached daemon is gone");
                            break;
                        }
                    }
                }
            }
            if restarts.len() > 3 {
                let message = format!("The Claude UI daemon stopped again and again.{}", log_hint());
                sidecar::log_line(&format!("[app] {message}"));
                set_status(&app, &message, true);
                restarts.clear();
                match wait_for_attach(&app, &dir) {
                    Some(_) => {}
                    None => return,
                }
            }
        }
    });
}

/// Ends the daemon this app started (an attached one keeps running) and keeps the app from starting another: the windows go first so the app feels closed.
/// Blocks up to the stop timeout of `sidecar::stop`; call it from a worker thread. False: a Quit or another stop is already running.
pub fn stop_owned(app: &AppHandle) -> bool {
    let shared = app.state::<Shared>();
    if shared.quitting.swap(true, Ordering::SeqCst) {
        return false;
    }
    for window in app.webview_windows().values() {
        let _ = window.hide();
    }
    let owned = shared.owned.lock().unwrap().take();
    if let Some(owned) = owned {
        sidecar::stop(owned);
    }
    true
}

/// Quit: ends the daemon this app started (an attached one keeps running), then exits.
pub fn quit(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if stop_owned(&app) {
            app.exit(0);
        }
    });
}

/// The app is exiting without a request we could hold back (macOS Cmd+Q and the Dock menu go straight to `Exit`): end the app's daemon now, in this thread.
pub fn stop_now(app: &AppHandle) {
    let shared = app.state::<Shared>();
    shared.quitting.store(true, Ordering::SeqCst);
    let owned = shared.owned.lock().unwrap().take();
    if let Some(owned) = owned {
        sidecar::stop(owned);
    }
}

fn connect(app: &AppHandle, port: u16, token: &str) {
    let shared = app.state::<Shared>();
    let new_origin = origin(port);
    // The same daemon again (restarted on its port): the page reconnects by itself, a navigation would drop its state.
    let same = shared.origin.lock().unwrap().as_deref() == Some(new_origin.as_str());
    *shared.origin.lock().unwrap() = Some(new_origin);
    if same {
        return;
    }
    let Some(main) = app.get_webview_window("main") else { return };
    let Ok(url) = pairing_url(port, token).parse() else { return };
    if main.navigate(url).is_err() {
        return;
    }
    sidecar::mark("navigated the main window");
    // The page applies the hash when it has loaded (web `hashchange`, same fragments as `claude-ui open`).
    let pending: Vec<String> = std::mem::take(&mut *shared.pending.lock().unwrap());
    if !pending.is_empty() {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(2));
            for fragment in pending {
                crate::deep_link::apply(&app, &fragment);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Exactly what `writeDaemonFile` writes (daemon-file.ts), with every optional field.
    const FILE: &str = r#"{"port":4280,"pid":4242,"version":"1.10.0","startedAt":"2026-12-20T02:00:00.000Z","attach":"/tmp/x.sock","schema":[1,2],"startedBy":"attach","exec":["node","cli.js"]}"#;

    fn write(dir: &Path, json: &str) {
        std::fs::write(dir.join("daemon.json"), json).unwrap();
    }

    #[test]
    fn reads_a_valid_daemon_json_and_ignores_unknown_fields() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), FILE);
        let info = read_daemon_file(dir.path()).unwrap();
        assert_eq!(info, DaemonInfo { port: 4280, pid: 4242, version: "1.10.0".into(), started_at: "2026-12-20T02:00:00.000Z".into() });
    }

    #[test]
    fn rejects_a_file_the_daemon_would_not_accept() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read_daemon_file(dir.path()).is_none());
        for bad in [r#"{"port":"4280","pid":1,"version":"1","startedAt":"x"}"#, r#"{"port":4280,"pid":1,"version":"1"}"#, r#"{"port":4280.5,"pid":1,"version":"1","startedAt":"x"}"#, "not json"] {
            write(dir.path(), bad);
            assert!(read_daemon_file(dir.path()).is_none(), "{bad}");
        }
    }

    #[test]
    fn the_token_is_trimmed_and_must_not_be_empty() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read_token(dir.path()).is_none());
        std::fs::write(dir.path().join("token"), "\n").unwrap();
        assert!(read_token(dir.path()).is_none());
        std::fs::write(dir.path().join("token"), "abc_-123\n").unwrap();
        assert_eq!(read_token(dir.path()).as_deref(), Some("abc_-123"));
    }

    #[test]
    fn pairing_url_uses_the_loopback_ip_and_a_fragment() {
        assert_eq!(pairing_url(4280, "tok"), "http://127.0.0.1:4280/#token=tok");
    }

    #[test]
    fn a_daemon_file_of_a_dead_process_is_not_a_daemon() {
        let dir = tempfile::tempdir().unwrap();
        // A port nothing listens on and a token: still not found because the port does not answer.
        write(dir.path(), r#"{"port":1,"pid":4294967294,"version":"1","startedAt":"x"}"#);
        std::fs::write(dir.path().join("token"), "t").unwrap();
        assert!(find(dir.path()).is_none());
    }

    #[test]
    fn own_process_is_alive() {
        assert!(pid_alive(std::process::id()));
    }
}
