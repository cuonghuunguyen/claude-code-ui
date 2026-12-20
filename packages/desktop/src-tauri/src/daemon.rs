//! Finds the running daemon of this machine: `<config>/daemon.json` (no token in it) plus `<config>/token`.
//! The main window shows the web app of that daemon, at `http://127.0.0.1:<port>/#token=<token>`
//! (the daemon binds 127.0.0.1, `localhost` may resolve to `::1` first).

use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Manager};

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

fn set_status(app: &AppHandle, text: &str) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.eval(format!("window.setStatus && window.setStatus({})", serde_json::to_string(text).unwrap_or_default()));
    }
}

/// Looks for the daemon every 2 s, then navigates the main window to it once. After that this app never navigates away:
/// the web app shows its own reconnect state when the daemon restarts.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let dir = crate::config_dir::current();
        let mut attempts = 0u32;
        loop {
            if let Some((info, token)) = find(&dir) {
                connect(&app, info.port, &token);
                return;
            }
            if attempts > 0 {
                set_status(&app, "Claude UI is not running. Start it with \"claude-ui\" in a terminal; this window connects by itself.");
            }
            attempts += 1;
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

fn connect(app: &AppHandle, port: u16, token: &str) {
    let shared = app.state::<Shared>();
    *shared.origin.lock().unwrap() = Some(origin(port));
    let Some(main) = app.get_webview_window("main") else { return };
    let Ok(url) = pairing_url(port, token).parse() else { return };
    if main.navigate(url).is_err() {
        return;
    }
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
