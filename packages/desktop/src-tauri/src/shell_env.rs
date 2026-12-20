//! The environment of the daemon the app starts. A GUI app on macOS and Linux starts with a minimal `PATH` (no Homebrew, nvm, `~/.local/bin`),
//! so `git`, `claude` hooks and project tools would not be found: the app asks the user's login shell for its environment once at start.
//! Windows apps get the user's environment as it is.

use std::collections::HashMap;

/// Separates what the shell prints while it starts (motd, `echo` in rc files) from `env -0`.
pub const MARKER: &[u8] = b"\0__CUI_ENV__\0";
/// Variables that change how the daemon or its Node.js behave and must not leak in from the app's own environment or the user's shell.
pub const STRIPPED: [&str; 3] = ["PORT", "NODE_OPTIONS", "ELECTRON_RUN_AS_NODE"];

/// `KEY=value` entries after the last marker, separated by NUL (values may hold `=` and newlines). None without a marker.
pub fn parse_env(out: &[u8]) -> Option<HashMap<String, String>> {
    let at = out.windows(MARKER.len()).rposition(|w| w == MARKER)?;
    let mut env = HashMap::new();
    for entry in out[at + MARKER.len()..].split(|b| *b == 0) {
        let text = String::from_utf8_lossy(entry);
        if let Some((key, value)) = text.split_once('=') {
            if !key.is_empty() {
                env.insert(key.to_string(), value.to_string());
            }
        }
    }
    Some(env)
}

/// The app's own environment with the usual tool folders added to `PATH`: used when the login shell cannot be asked.
pub fn fallback_env(mut base: HashMap<String, String>) -> HashMap<String, String> {
    let extra = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
    let path = match base.get("PATH").filter(|p| !p.is_empty()) {
        Some(p) => format!("{p}:{extra}"),
        None => extra.to_string(),
    };
    base.insert("PATH".into(), path);
    base
}

pub fn without_stripped(mut env: HashMap<String, String>) -> HashMap<String, String> {
    for key in STRIPPED {
        env.remove(key);
    }
    env
}

/// The config directory a `claude-ui` started from this environment uses (the same rule as the daemon's `configDir()`): with the login shell's
/// environment the app, its daemon and a terminal `claude-ui` agree, even when the shell's rc files set `XDG_CONFIG_HOME`.
pub fn config_dir_of(env: &HashMap<String, String>) -> std::path::PathBuf {
    let get = |key: &str| env.get(key).cloned();
    let home = get("HOME").or_else(|| get("USERPROFILE")).map(std::path::PathBuf::from).unwrap_or_default();
    crate::config_dir::config_dir(&get, &home, cfg!(windows), &|p| p.exists())
}

#[cfg(unix)]
mod login {
    use std::io::Read;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    /// Runs `<shell> -l -i -c '<print marker>; /usr/bin/env -0'` (stdin null) and returns what it printed, or why not. The whole process group is killed at the timeout.
    pub fn ask(shell: &str, timeout: Duration) -> Result<Vec<u8>, String> {
        let script = r#"printf '\0__CUI_ENV__\0'; /usr/bin/env -0"#;
        let mut child = Command::new(shell)
            .args(["-l", "-i", "-c", script])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .map_err(|e| format!("could not start {shell}: {e}"))?;
        let mut stdout = child.stdout.take().ok_or("no stdout")?;
        // Read on a thread: a grandchild that keeps the pipe open after a kill must not block us.
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf);
            let _ = tx.send(buf);
        });
        let start = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(_)) => return rx.recv_timeout(Duration::from_secs(2)).map_err(|_| "the shell left its output open".to_string()),
                Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(25)),
                Ok(None) => {
                    unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
                    let _ = child.wait();
                    return Err(format!("{shell} did not answer within {} s", timeout.as_secs()));
                }
                Err(e) => return Err(e.to_string()),
            }
        }
    }
}

/// The environment for the daemon: the login shell's (macOS, Linux), else the app's with a wider PATH; `PORT`, `NODE_OPTIONS` and `ELECTRON_RUN_AS_NODE` removed.
/// Blocks up to 5 s: call it off the UI thread. Logs once through `log` when the shell could not be asked.
pub fn resolve(log: &dyn Fn(&str)) -> HashMap<String, String> {
    let own: HashMap<String, String> = std::env::vars().collect();
    #[cfg(unix)]
    {
        let shell = own.get("SHELL").filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| if cfg!(target_os = "macos") { "/bin/zsh".into() } else { "/bin/bash".into() });
        match login::ask(&shell, std::time::Duration::from_secs(5)).and_then(|out| parse_env(&out).ok_or_else(|| "no environment in its output".to_string())) {
            Ok(env) if env.contains_key("PATH") => return without_stripped(env),
            Ok(_) => log("the login shell printed no PATH; using the app's environment"),
            Err(why) => log(&format!("could not read the login shell environment ({why}); using the app's environment")),
        }
        return without_stripped(fallback_env(own));
    }
    #[cfg(not(unix))]
    {
        let _ = log;
        without_stripped(own)
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::Duration;

    #[test]
    fn parses_the_env_after_the_marker_and_ignores_the_noise_before_it() {
        let mut out = b"Last login: today\nwelcome to the machine\n".to_vec();
        out.extend_from_slice(MARKER);
        out.extend_from_slice(b"PATH=/opt/homebrew/bin:/usr/bin\0EQ=a=b=c\0MULTI=line1\nline2\0EMPTY=\0");
        let env = parse_env(&out).unwrap();
        assert_eq!(env["PATH"], "/opt/homebrew/bin:/usr/bin");
        assert_eq!(env["EQ"], "a=b=c");
        assert_eq!(env["MULTI"], "line1\nline2");
        assert_eq!(env["EMPTY"], "");
        assert_eq!(env.len(), 4);
        assert!(parse_env(b"PATH=/x\0").is_none());
    }

    #[test]
    fn the_daemon_never_gets_port_node_options_or_electron_run_as_node() {
        let env = without_stripped(HashMap::from([("PORT".into(), "1".into()), ("NODE_OPTIONS".into(), "--x".into()), ("ELECTRON_RUN_AS_NODE".into(), "1".into()), ("HOME".into(), "/h".into())]));
        assert_eq!(env, HashMap::from([("HOME".to_string(), "/h".to_string())]));
    }

    #[test]
    fn the_config_dir_follows_the_login_shells_environment() {
        let env = HashMap::from([("XDG_CONFIG_HOME".to_string(), "/from/zshrc".to_string()), ("HOME".to_string(), "/h".to_string())]);
        assert_eq!(config_dir_of(&env), std::path::Path::new("/from/zshrc").join("claude-ui"));
        assert_eq!(config_dir_of(&HashMap::from([("HOME".to_string(), "/h".to_string())])), std::path::Path::new("/h/.config/claude-ui"));
    }

    #[test]
    fn fallback_adds_the_tool_folders_after_the_app_path() {
        let env = fallback_env(HashMap::from([("PATH".into(), "/a".into())]));
        assert_eq!(env["PATH"], "/a:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin");
        assert!(fallback_env(HashMap::new())["PATH"].starts_with("/opt/homebrew/bin"));
    }

    fn fake_shell(body: &str) -> String {
        let dir = tempfile::tempdir().unwrap().keep();
        let path = dir.join("shell");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path.to_string_lossy().into_owned()
    }

    /// `login::ask`, again when the kernel says the script is still open for writing by a thread of another test that forked meanwhile (ETXTBSY).
    fn ask(shell: &str, timeout: Duration) -> Result<Vec<u8>, String> {
        for _ in 0..20 {
            match login::ask(shell, timeout) {
                Err(e) if e.contains("Text file busy") => std::thread::sleep(Duration::from_millis(50)),
                other => return other,
            }
        }
        login::ask(shell, timeout)
    }

    #[test]
    fn asks_a_login_shell_and_reads_its_environment() {
        let shell = fake_shell(r#"printf 'motd\n'; printf '\0__CUI_ENV__\0PATH=/from/shell\0FOO=bar\0'"#);
        let out = ask(&shell, Duration::from_secs(5)).unwrap();
        assert_eq!(parse_env(&out).unwrap()["PATH"], "/from/shell");
    }

    #[test]
    fn a_shell_that_hangs_is_killed_at_the_timeout() {
        let shell = fake_shell("sleep 30");
        let start = std::time::Instant::now();
        assert!(ask(&shell, Duration::from_millis(300)).unwrap_err().contains("did not answer"));
        assert!(start.elapsed() < Duration::from_secs(5));
    }
}
