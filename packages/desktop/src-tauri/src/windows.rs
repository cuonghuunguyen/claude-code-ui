//! The windows: the main window (the loader page, then the web app of the daemon) and the popup windows the web app opens
//! with `window.open` (ADR 0018). The link policy lives in `classify`.

use std::sync::atomic::{AtomicU32, Ordering};

use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use url::Url;

use crate::daemon::Shared;

#[derive(Debug, PartialEq)]
pub enum Target {
    /// The web app of the daemon (same origin).
    Daemon,
    /// `about:blank`: a window the page fills later (OAuth sign-in opens a blank tab, then sets its location).
    Blank,
    /// The local loader page of this app.
    Loader,
    /// `data:`, `blob:`, `about:srcdoc`: content the page made itself (sandboxed previews).
    Inline,
    /// A web or mail link: the default browser.
    External,
    /// Anything else (`file:`, custom schemes).
    Deny,
}

/// What a URL is for the window policy. `daemon_origin` is `http://127.0.0.1:<port>` once connected.
pub fn classify(url: &Url, daemon_origin: Option<&str>) -> Target {
    match url.scheme() {
        "about" => match url.path() {
            "blank" => Target::Blank,
            "srcdoc" => Target::Inline,
            _ => Target::Deny,
        },
        "data" | "blob" => Target::Inline,
        "tauri" => Target::Loader,
        "http" | "https" => {
            if daemon_origin == Some(url.origin().ascii_serialization().as_str()) {
                Target::Daemon
            } else if url.host_str() == Some("tauri.localhost") {
                Target::Loader
            } else {
                Target::External
            }
        }
        "mailto" => Target::External,
        _ => Target::Deny,
    }
}

fn daemon_origin(app: &AppHandle) -> Option<String> {
    app.state::<Shared>().origin.lock().unwrap().clone()
}

fn open_in_browser(app: &AppHandle, url: &Url) {
    if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
        eprintln!("claude-ui: could not open a link in the browser: {e}");
    }
}

/// The marker the web app reads (`packages/web/src/desktop.ts`), set before the page scripts run, on the daemon's pages only.
fn init_script(app: &AppHandle) -> String {
    let marker = serde_json::json!({ "version": app.package_info().version.to_string(), "platform": std::env::consts::OS });
    format!(
        "(() => {{ if (location.protocol === 'http:' && location.hostname === '127.0.0.1' && window.top === window) window.__CLAUDE_UI_DESKTOP__ = Object.freeze({marker}); }})();"
    )
}

pub fn main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Claude UI")
        .inner_size(1280.0, 820.0)
        .min_inner_size(480.0, 360.0)
        // The composer takes HTML5 file drops; the native handler would swallow them on Windows.
        .disable_drag_drop_handler()
        .initialization_script(init_script(app))
        .on_navigation(navigation_policy(app.clone(), None))
        .on_new_window(new_window_policy(app.clone()))
        .build()
}

/// Top-level navigations of the main window and of popups. `popup`: the label of the popup, if it is one.
/// The handler also sees navigations of frames (WKWebView, WebKitGTK), so everything a sandboxed frame loads stays allowed.
fn navigation_policy(app: AppHandle, popup: Option<String>) -> impl Fn(&Url) -> bool + Send + 'static {
    move |url| match classify(url, daemon_origin(&app).as_deref()) {
        Target::Daemon | Target::Blank | Target::Loader | Target::Inline => {
            // A popup that opened blank stays hidden until its page is ours (see `new_window_policy`).
            if let (Some(label), Target::Daemon) = (&popup, classify(url, daemon_origin(&app).as_deref())) {
                let app = app.clone();
                let label = label.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(w) = app.get_webview_window(&label) {
                        let _ = w.show();
                    }
                });
            }
            true
        }
        Target::External => {
            open_in_browser(&app, url);
            // A blank popup sent to an external page (OAuth sign-in) is only a carrier: the browser has the page now.
            if let Some(label) = &popup {
                let app = app.clone();
                let label = label.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(w) = app.get_webview_window(&label) {
                        if w.url().map(|u| classify(&u, None) == Target::Blank).unwrap_or(false) {
                            let _ = w.close();
                        }
                    }
                });
            }
            false
        }
        Target::Deny => false,
    }
}

static POPUPS: AtomicU32 = AtomicU32::new(1);

/// `window.open`: the daemon's pages and `about:blank` become a popup window of this app, other links the default browser.
fn new_window_policy(app: AppHandle) -> impl Fn(Url, NewWindowFeatures) -> NewWindowResponse<tauri::Wry> + Send + 'static {
    move |url, features| match classify(&url, daemon_origin(&app).as_deref()) {
        target @ (Target::Daemon | Target::Blank) => match popup(&app, features, target == Target::Blank) {
            Ok(window) => NewWindowResponse::Create { window },
            Err(e) => {
                eprintln!("claude-ui: could not open a popup window: {e}");
                NewWindowResponse::Deny
            }
        },
        Target::External => {
            open_in_browser(&app, &url);
            NewWindowResponse::Deny
        }
        _ => NewWindowResponse::Deny,
    }
}

/// `hidden`: a blank popup shows when its page is ours; one that goes to the browser instead never shows.
fn popup(app: &AppHandle, features: NewWindowFeatures, hidden: bool) -> tauri::Result<WebviewWindow> {
    let label = format!("popup-{}", POPUPS.fetch_add(1, Ordering::Relaxed));
    WebviewWindowBuilder::new(app, &label, WebviewUrl::External("about:blank".parse().expect("static url")))
        .window_features(features)
        .title("Claude UI")
        .visible(!hidden)
        .disable_drag_drop_handler()
        .initialization_script(init_script(app))
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .on_navigation(navigation_policy(app.clone(), Some(label.clone())))
        .on_new_window(new_window_policy(app.clone()))
        .build()
}

/// Shows and focuses the main window, also when it is hidden to the tray or minimized.
pub fn show_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "http://127.0.0.1:4280";

    fn class(url: &str) -> Target {
        classify(&Url::parse(url).unwrap(), Some(ORIGIN))
    }

    #[test]
    fn the_daemon_origin_stays_in_the_app() {
        assert_eq!(class("http://127.0.0.1:4280/"), Target::Daemon);
        assert_eq!(class("http://127.0.0.1:4280/popup#x?y=1"), Target::Daemon);
        assert_eq!(class("about:blank"), Target::Blank);
    }

    #[test]
    fn other_web_and_mail_links_go_to_the_browser() {
        assert_eq!(class("https://example.com/a"), Target::External);
        assert_eq!(class("http://127.0.0.1:9999/"), Target::External);
        assert_eq!(class("http://localhost:4280/"), Target::External);
        assert_eq!(class("mailto:a@example.com"), Target::External);
        // Before the main window is connected nothing is the daemon.
        assert_eq!(classify(&Url::parse("http://127.0.0.1:4280/").unwrap(), None), Target::External);
    }

    #[test]
    fn local_pages_and_inline_content_are_allowed_and_files_are_not() {
        assert_eq!(class("tauri://localhost/index.html"), Target::Loader);
        assert_eq!(class("http://tauri.localhost/"), Target::Loader);
        assert_eq!(class("blob:http://127.0.0.1:4280/1-2"), Target::Inline);
        assert_eq!(class("data:text/html,x"), Target::Inline);
        assert_eq!(class("about:srcdoc"), Target::Inline);
        assert_eq!(class("file:///etc/passwd"), Target::Deny);
        assert_eq!(class("javascript:alert(1)"), Target::Deny);
    }
}
