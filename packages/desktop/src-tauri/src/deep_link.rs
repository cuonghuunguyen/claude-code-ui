//! `claude-ui://` links: `claude-ui://session/<id>` and `claude-ui://open?path=<absolute path>`.
//! They become the same URL fragments as `claude-ui open` (packages/daemon/src/ctl/commands.ts), applied to the main window.

use std::path::Path;

use tauri::{AppHandle, Manager};
use url::Url;

use crate::daemon::Shared;

/// JS `encodeURIComponent`: everything but `A-Za-z0-9 - _ . ! ~ * ' ( )` is percent-encoded as UTF-8.
pub fn encode_uri_component(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn valid_session_id(id: &str) -> bool {
    (1..=100).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The fragment (with `#`) a link stands for, or None for anything this app does not accept.
/// `is_dir` tells what a path is: Some(true) a folder, Some(false) a file, None it does not exist.
pub fn fragment_for(url: &Url, is_dir: impl Fn(&Path) -> Option<bool>) -> Option<String> {
    if url.scheme() != "claude-ui" {
        return None;
    }
    match url.host_str()? {
        "session" => {
            let id = url.path().strip_prefix('/')?;
            valid_session_id(id).then(|| format!("#{id}"))
        }
        "open" => {
            let path = url.query_pairs().find(|(k, _)| k == "path")?.1.into_owned();
            if !Path::new(&path).is_absolute() {
                return None;
            }
            let kind = if is_dir(Path::new(&path))? { "open-folder" } else { "open-file" };
            Some(format!("#{kind}={}", encode_uri_component(&path)))
        }
        _ => None,
    }
}

/// Handles the links of an open request or of a second launch: applies each valid one, then shows the main window.
pub fn handle(app: &AppHandle, urls: Vec<Url>) {
    for url in urls {
        match fragment_for(&url, |p| std::fs::metadata(p).ok().map(|m| m.is_dir())) {
            Some(fragment) => deliver(app, fragment),
            None => eprintln!("claude-ui: ignored deep link with an unsupported form"),
        }
    }
    crate::windows::show_main(app);
}

fn deliver(app: &AppHandle, fragment: String) {
    let shared = app.state::<Shared>();
    if shared.origin.lock().unwrap().is_some() {
        apply(app, &fragment);
    } else {
        shared.pending.lock().unwrap().push(fragment);
    }
}

/// Sets the hash of the web app; the page handles `#<session id>`, `#open-folder=` and `#open-file=` on `hashchange`.
pub fn apply(app: &AppHandle, fragment: &str) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.eval(format!("location.hash = {}", serde_json::to_string(fragment).unwrap_or_default()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frag(link: &str) -> Option<String> {
        // Paths ending in "dir" are folders, "missing" does not exist, the others are files.
        fragment_for(&Url::parse(link).unwrap(), |p| {
            let name = p.file_name()?.to_string_lossy().into_owned();
            if name == "missing" {
                None
            } else {
                Some(name.ends_with("dir"))
            }
        })
    }

    #[test]
    fn a_session_link_opens_that_session() {
        assert_eq!(frag("claude-ui://session/abc-123_X").as_deref(), Some("#abc-123_X"));
    }

    #[test]
    fn a_bad_session_id_is_ignored() {
        assert_eq!(frag("claude-ui://session/..%2Fx"), None);
        assert_eq!(frag("claude-ui://session/a/b"), None);
        assert_eq!(frag(&format!("claude-ui://session/{}", "a".repeat(101))), None);
        assert_eq!(frag("claude-ui://session/"), None);
    }

    #[test]
    fn an_open_link_opens_a_folder_or_a_file_and_ignores_the_rest() {
        assert_eq!(frag("claude-ui://open?path=/work/my%20dir").as_deref(), Some("#open-folder=%2Fwork%2Fmy%20dir"));
        assert_eq!(frag("claude-ui://open?path=/work/a.ts").as_deref(), Some("#open-file=%2Fwork%2Fa.ts"));
        assert_eq!(frag("claude-ui://open?path=/work/missing"), None);
        assert_eq!(frag("claude-ui://open?path=relative/file"), None);
        assert_eq!(frag("claude-ui://open"), None);
        assert_eq!(frag("claude-ui://delete/everything"), None);
        assert_eq!(frag("https://session/abc"), None);
    }

    #[test]
    fn the_path_is_encoded_like_encode_uri_component() {
        assert_eq!(encode_uri_component("/a b/#c%/é.ts"), "%2Fa%20b%2F%23c%25%2F%C3%A9.ts");
        assert_eq!(encode_uri_component("A-z_0.9!~*'()"), "A-z_0.9!~*'()");
    }
}
