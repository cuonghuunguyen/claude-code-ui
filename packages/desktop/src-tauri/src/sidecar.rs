//! The bundled daemon (ADR 0019): the app's Node.js sidecar runs `desktop-boot.js` (packages/daemon/src/desktop-boot.ts), which prepares the
//! runtime folder (first start: downloads the Agent SDK and Claude Code) and then runs the daemon. This module starts it, reads its output,
//! keeps `<config>/desktop-daemon.log` and stops it on Quit.

use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// What `desktop-boot.js` prints for the app: `CLAUDE_UI_DESKTOP phase=download|start` and `CLAUDE_UI_DESKTOP error=<sentence>`.
#[derive(Debug, PartialEq)]
pub enum Line {
    Download,
    Start,
    Error(String),
    Log,
}

pub fn parse_line(line: &str) -> Line {
    match line.trim_end().strip_prefix("CLAUDE_UI_DESKTOP ") {
        Some("phase=download") => Line::Download,
        Some("phase=start") => Line::Start,
        Some(rest) => rest.strip_prefix("error=").map_or(Line::Log, |e| Line::Error(e.to_string())),
        None => Line::Log,
    }
}

/// What the watcher of daemon.rs receives from the output reader.
#[derive(Debug)]
pub enum Event {
    Line(String),
    Exited(Option<i32>),
}

/// The daemon this app started and owns: Quit stops it.
pub struct Owned {
    child: CommandChild,
    pub pid: u32,
    exited: Arc<AtomicBool>,
}

impl Owned {
    pub fn exited(&self) -> bool {
        self.exited.load(Ordering::SeqCst)
    }
}

static START: OnceLock<Instant> = OnceLock::new();
static LOG: Mutex<Option<PathBuf>> = Mutex::new(None);
const LOG_MAX: u64 = 5 * 1024 * 1024;

/// Milliseconds since the app started: the cold start marks of `desktop-daemon.log`.
pub fn mark_start() {
    let _ = START.set(Instant::now());
}

pub fn set_log_dir(dir: &Path) {
    let _ = std::fs::create_dir_all(dir);
    *LOG.lock().unwrap() = Some(dir.join("desktop-daemon.log"));
}

pub fn log_path() -> Option<PathBuf> {
    LOG.lock().unwrap().clone()
}

/// Appends one line to the log (rotates at 5 MB, keeps one old file).
pub fn log_line(line: &str) {
    let Some(path) = log_path() else { return };
    if std::fs::metadata(&path).map(|m| m.len() > LOG_MAX).unwrap_or(false) {
        let _ = std::fs::rename(&path, path.with_extension("log.1"));
    }
    // The daemon's last line may end without a newline (its QR code resets the colors): an app mark starts on its own line.
    let own_line = line.starts_with("[app]") && std::fs::read(&path).is_ok_and(|b| b.last().is_some_and(|c| *c != b'\n'));
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "{}{line}", if own_line { "\n" } else { "" });
    }
}

/// An app-side mark with elapsed milliseconds and the wall clock: `[app] t+1234ms <what> @<unix ms>`.
pub fn mark(what: &str) {
    let t = START.get().map_or(0, |s| s.elapsed().as_millis());
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let line = format!("[app] t+{t}ms {what} @{now}");
    eprintln!("claude-ui: {line}");
    log_line(&line);
}

/// Starts `node desktop-boot.js --no-open [--port 0]` with `env`; the output goes to the log and, line by line, to `tx`.
/// `--port 0` is the retry after the saved port was in use.
pub fn start(app: &AppHandle, env: HashMap<String, String>, any_port: bool, tx: Sender<Event>) -> Result<Owned, String> {
    let boot = app.path().resource_dir().map_err(|e| e.to_string())?.join("app").join("dist").join("desktop-boot.js");
    if !boot.exists() {
        return Err(format!("the app is incomplete: {} is missing", boot.display()));
    }
    let mut args = vec![boot.to_string_lossy().into_owned(), "--no-open".to_string()];
    if any_port {
        args.extend(["--port".into(), "0".into()]);
    }
    let (mut rx, child) = app.shell().sidecar("node").map_err(|e| e.to_string())?.args(args).env_clear().envs(env).spawn().map_err(|e| e.to_string())?;
    let pid = child.pid();
    mark(&format!("spawned the daemon (pid {pid}{})", if any_port { ", any port" } else { "" }));
    let exited = Arc::new(AtomicBool::new(false));
    let flag = exited.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) | CommandEvent::Stderr(bytes) => {
                    for line in String::from_utf8_lossy(&bytes).lines() {
                        log_line(line);
                        let _ = tx.send(Event::Line(line.to_string()));
                    }
                }
                CommandEvent::Error(e) => {
                    log_line(&format!("[app] {e}"));
                    let _ = tx.send(Event::Line(e));
                }
                CommandEvent::Terminated(p) => {
                    flag.store(true, Ordering::SeqCst);
                    mark(&format!("the daemon ended (code {:?}, signal {:?})", p.code, p.signal));
                    let _ = tx.send(Event::Exited(p.code));
                    break;
                }
                _ => {}
            }
        }
    });
    Ok(Owned { child, pid, exited })
}

/// Quit: ends the daemon this app started. Unix: SIGTERM to the wrapper (it passes it on; the daemon closes its CLIs and removes daemon.json),
/// 10 s to end; if the wrapper is gone and the daemon of `config_dir` still runs (it is ours), SIGTERM to it; after the 10 s a kill of both.
/// Windows: the wrapper is killed and the daemon, which watches its parent chain, ends with it.
pub fn stop(owned: Owned, config_dir: &Path) {
    mark("stopping the daemon");
    let daemon = crate::daemon::read_daemon_file(config_dir).map(|i| i.pid);
    #[cfg(unix)]
    {
        let alive = |o: &Owned| !o.exited() || daemon.is_some_and(crate::daemon::pid_alive);
        if !owned.exited() {
            unsafe { libc::kill(owned.pid as i32, libc::SIGTERM) };
        } else if let Some(pid) = daemon.filter(|p| crate::daemon::pid_alive(*p)) {
            unsafe { libc::kill(pid as i32, libc::SIGTERM) };
        }
        let start = Instant::now();
        while alive(&owned) && start.elapsed() < Duration::from_secs(10) {
            std::thread::sleep(Duration::from_millis(50));
        }
        if alive(&owned) {
            let _ = owned.child.kill();
            if let Some(pid) = daemon.filter(|p| crate::daemon::pid_alive(*p)) {
                unsafe { libc::kill(pid as i32, libc::SIGKILL) };
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = daemon;
        let _ = owned.child.kill();
    }
    mark("the daemon is stopped");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_lines_of_the_boot_script() {
        assert_eq!(parse_line("CLAUDE_UI_DESKTOP phase=download"), Line::Download);
        assert_eq!(parse_line("CLAUDE_UI_DESKTOP phase=start\n"), Line::Start);
        assert_eq!(parse_line("CLAUDE_UI_DESKTOP error=Claude Code could not be downloaded (HTTP 503)"), Line::Error("Claude Code could not be downloaded (HTTP 503)".into()));
        assert_eq!(parse_line("claude-ui daemon on http://127.0.0.1:4280"), Line::Log);
        assert_eq!(parse_line("CLAUDE_UI_DESKTOP phase=unknown"), Line::Log);
    }
}
