//! The config directory of the daemon: a mirror of `configDir()` in `packages/daemon/src/token.ts`.
//! `$XDG_CONFIG_HOME/claude-ui`, else `~/.config/claude-ui` (macOS too). On Windows, without `XDG_CONFIG_HOME`,
//! `%APPDATA%\claude-ui`, unless the `~/.config/claude-ui` of an older install exists (its pairing and state stay).

use std::path::{Path, PathBuf};

pub fn config_dir(env: &dyn Fn(&str) -> Option<String>, home: &Path, windows: bool, exists: &dyn Fn(&Path) -> bool) -> PathBuf {
    // An empty variable counts as unset, as in the daemon (`env.X || ...`).
    let var = |key: &str| env(key).filter(|v| !v.is_empty());
    let xdg_home = var("XDG_CONFIG_HOME");
    let xdg = xdg_home.clone().map_or_else(|| home.join(".config"), PathBuf::from).join("claude-ui");
    if windows && xdg_home.is_none() {
        if let Some(appdata) = var("APPDATA") {
            if !exists(&xdg) {
                return PathBuf::from(appdata).join("claude-ui");
            }
        }
    }
    xdg
}

/// The config directory of this process, the one the daemon of this user and environment uses.
pub fn current() -> PathBuf {
    let env = |key: &str| std::env::var(key).ok();
    let home = env("HOME").or_else(|| env("USERPROFILE")).map(PathBuf::from).unwrap_or_default();
    config_dir(&env, &home, cfg!(windows), &|p| p.exists())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |key| pairs.iter().find(|(k, _)| *k == key).map(|(_, v)| v.to_string())
    }

    #[test]
    fn xdg_wins() {
        let dir = config_dir(&vars(&[("XDG_CONFIG_HOME", "/x/cfg")]), Path::new("/home/me"), false, &|_| false);
        assert_eq!(dir, Path::new("/x/cfg").join("claude-ui"));
    }

    #[test]
    fn home_config_is_the_default_on_macos_and_linux() {
        let dir = config_dir(&vars(&[]), Path::new("/home/me"), false, &|_| false);
        assert_eq!(dir, Path::new("/home/me").join(".config").join("claude-ui"));
        // An empty XDG_CONFIG_HOME is unset, as in the daemon.
        assert_eq!(config_dir(&vars(&[("XDG_CONFIG_HOME", "")]), Path::new("/home/me"), false, &|_| false), dir);
    }

    #[test]
    fn windows_uses_appdata_without_xdg_and_without_an_older_home_config() {
        let env = vars(&[("APPDATA", "C:\\Users\\me\\AppData\\Roaming")]);
        let dir = config_dir(&env, Path::new("C:\\Users\\me"), true, &|_| false);
        assert_eq!(dir, PathBuf::from("C:\\Users\\me\\AppData\\Roaming").join("claude-ui"));
    }

    #[test]
    fn windows_keeps_the_older_home_config_and_xdg() {
        let env = vars(&[("APPDATA", "C:\\Users\\me\\AppData\\Roaming")]);
        let home = Path::new("C:\\Users\\me");
        let old = home.join(".config").join("claude-ui");
        assert_eq!(config_dir(&env, home, true, &|p| p == old), old);
        let env = vars(&[("APPDATA", "C:\\A"), ("XDG_CONFIG_HOME", "D:\\cfg")]);
        assert_eq!(config_dir(&env, home, true, &|_| false), PathBuf::from("D:\\cfg").join("claude-ui"));
    }
}
