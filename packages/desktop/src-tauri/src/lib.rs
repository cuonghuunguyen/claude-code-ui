//! Claude UI desktop app: a window on the web app of the daemon of this machine (docs/spec.md "Desktop app").

mod config_dir;
mod daemon;
mod deep_link;
#[cfg(target_os = "macos")]
mod menu;
mod shell_env;
#[cfg(feature = "webdriver")]
mod smoke;
mod sidecar;
mod tray;
mod updater;
mod windows;

use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;

fn urls_of(args: &[String]) -> Vec<url::Url> {
    args.iter().filter(|a| a.starts_with("claude-ui://")).filter_map(|a| a.parse().ok()).collect()
}

#[cfg(all(feature = "webdriver", not(debug_assertions)))]
compile_error!("the `webdriver` feature opens a WebDriver server: debug (smoke test) builds only");

pub fn run() {
    let builder = tauri::Builder::default();
    // First plugin: a second launch (Windows and Linux pass a deep link in argv) forwards to this process and exits.
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        let urls = urls_of(&argv);
        if urls.is_empty() {
            windows::show_main(app);
        } else {
            deep_link::handle(app, urls);
        }
    }));
    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        // Only the main window keeps its geometry; popups get theirs from the page that opens them.
        .plugin(tauri_plugin_window_state::Builder::new().with_filter(|label| label == "main").build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(daemon::Shared::default());
    // Smoke test build only (packages/desktop/smoke): a WebDriver server that starts when TAURI_WEBDRIVER_PORT is set. Release builds never enable the feature.
    #[cfg(feature = "webdriver")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());
    #[cfg(target_os = "macos")]
    let builder = builder.enable_macos_default_menu(false).menu(menu::build);

    let app = builder
        .setup(|app| {
            sidecar::mark_start();
            let handle = app.handle().clone();
            windows::main_window(&handle)?;
            tray::build(&handle)?;
            let opened = handle.clone();
            app.deep_link().on_open_url(move |event| deep_link::handle(&opened, event.urls()));
            // A launch by a link (Windows and Linux: argv; macOS gets an open-url event instead).
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                deep_link::handle(&handle, urls);
            }
            #[cfg(feature = "webdriver")]
            {
                smoke::raise_main(&handle);
                smoke::watch_quit_file(handle.clone());
            }
            daemon::watch(handle.clone());
            updater::check_at_start(&handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            // The close button hides the main window; the app keeps running in the tray (Quit: Cmd+Q or the tray menu).
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building the Claude UI desktop app");

    app.run(|app, event| {
        // Cmd+Q, the menu and the tray: the daemon this app started ends first (daemon::quit exits again when it is done).
        if let RunEvent::Exit = &event {
            sidecar::mark("exit");
            daemon::stop_now(app);
        }
        if let RunEvent::ExitRequested { api, code, .. } = &event {
            sidecar::mark(&format!("exit requested (code {code:?})"));
            if !app.state::<daemon::Shared>().quitting.load(std::sync::atomic::Ordering::SeqCst) {
                api.prevent_exit();
                daemon::quit(app);
            }
        }
        // macOS: a click on the Dock icon shows the window again.
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            windows::show_main(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}
