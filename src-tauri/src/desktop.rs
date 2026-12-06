// Desktop (Windows) shell: tray, global Play/Pause shortcut, close-to-tray, autostart and updates.
// The UI is the same React app; it talks to this file through the commands below
// (see src/lib/tauriBridge.ts, which exposes them as `window.ambient`).
use crate::{migrate, volume};

use std::{fs, path::PathBuf, sync::Mutex, time::Duration};

use serde_json::{json, Value};
use tauri::{
    image::Image,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_updater::UpdaterExt;

const PORT: u16 = 47821;
const TRAY_ID: &str = "main";
const SHORTCUT: &str = "ctrl+alt+p";
const SHORTCUT_NEXT: &str = "ctrl+alt+right";
const SHORTCUT_PREV: &str = "ctrl+alt+left";
const UPDATE_CHECK: Duration = Duration::from_secs(6 * 3600);

#[derive(Default)]
struct Inner {
    /// localStorage left behind by the Electron app, until the UI has taken it.
    electron_storage: Option<std::collections::BTreeMap<String, String>>,
    playing: bool,
    quitting: bool,
    asking: bool,
    update_version: Option<String>,
    update: Option<(tauri_plugin_updater::Update, Vec<u8>)>,
    /// A version this app tried to update to and didn't get (the installer stopped or never ran).
    update_failed: Option<String>,
    /// Window size, place and maximised state from before the mini player.
    mini_restore: Option<(PhysicalSize<u32>, PhysicalPosition<i32>, bool)>,
}
struct Shared(Mutex<Inner>);

// ---------- settings.json (language, close action) ----------
fn settings_path(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().unwrap_or_default().join("settings.json")
}
fn read_settings(app: &AppHandle) -> Value {
    fs::read_to_string(settings_path(app)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(json!({}))
}
fn write_setting(app: &AppHandle, key: &str, value: Value) {
    let mut s = read_settings(app);
    s[key] = value;
    let path = settings_path(app);
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let _ = fs::write(path, s.to_string());
}

// ---------- translated strings ----------
struct Text {
    open: &'static str,
    play: &'static str,
    pause: &'static str,
    autostart: &'static str,
    keep: &'static str,
    quit: &'static str,
    update: &'static str,
    version: &'static str,
    ask_message: &'static str,
    ask_detail: &'static str,
    ask_tray: &'static str,
    ask_quit: &'static str,
    ask_cancel: &'static str,
}
const EN: Text = Text {
    open: "Open Ambient Sound Mixer",
    play: "Play",
    pause: "Pause",
    autostart: "Start with Windows",
    keep: "Keep playing when the window is closed",
    quit: "Quit",
    update: "Restart to update to v",
    version: "Version ",
    ask_message: "Keep playing after closing the window?",
    ask_detail: "Keep playing: the window closes but the sound continues from the tray icon next to the clock.\n\nQuit: closing the window stops everything.\n\nYour choice is remembered. Change it any time from the tray menu.",
    ask_tray: "Keep playing in tray",
    ask_quit: "Quit",
    ask_cancel: "Cancel",
};
const TH: Text = Text {
    open: "เปิด Ambient Sound Mixer",
    play: "เล่น",
    pause: "หยุดชั่วคราว",
    autostart: "เปิดพร้อม Windows",
    keep: "เล่นต่อเมื่อปิดหน้าต่าง",
    quit: "ออกจากแอป",
    update: "รีสตาร์ทเพื่ออัปเดตเป็น v",
    version: "เวอร์ชัน ",
    ask_message: "เล่นเสียงต่อหลังปิดหน้าต่างไหม?",
    ask_detail: "เล่นต่อ: หน้าต่างจะปิด แต่เสียงยังเล่นต่อจากไอคอนข้างนาฬิกา\n\nออกจากแอป: ปิดหน้าต่างแล้วหยุดทุกอย่าง\n\nแอปจะจำคำตอบไว้ เปลี่ยนได้ตลอดจากเมนูที่ไอคอน",
    ask_tray: "เล่นต่อใน tray",
    ask_quit: "ออกจากแอป",
    ask_cancel: "ยกเลิก",
};
fn text(app: &AppHandle) -> &'static Text {
    match read_settings(app)["lang"].as_str() {
        Some("th") => &TH,
        Some(_) => &EN,
        // Before the UI reports a choice: guess from the OS language.
        None => {
            let thai = std::env::var("LANG").map(|l| l.starts_with("th")).unwrap_or(false);
            if thai { &TH } else { &EN }
        }
    }
}

// ---------- window / quit ----------
fn create_window(app: &AppHandle, hidden: bool) -> tauri::Result<WebviewWindow> {
    let url = if cfg!(debug_assertions) {
        WebviewUrl::default() // `tauri dev` serves the Vite dev server
    } else {
        // YouTube embeds need a real http origin (a Referer), so the built UI is served locally.
        WebviewUrl::External(format!("http://localhost:{PORT}").parse().unwrap())
    };
    WebviewWindowBuilder::new(app, "main", url)
        .title("Ambient Sound Mixer")
        .inner_size(1280.0, 800.0)
        .min_inner_size(900.0, 600.0)
        .visible(!hidden)
        // One bar like the Electron app: the UI's title bar has its own window buttons.
        .decorations(false)
        .shadow(true)
        // Let the page handle drag and drop itself (reordering the queue and playlists, dropping
        // a CSV file). Tauri's own handler, for files dropped on the window, blocked all of it.
        .disable_drag_drop_handler()
        .background_color(tauri::window::Color(10, 11, 16, 255))
        // Keep playing while hidden/minimised, and let the alarm start audio without a click.
        .additional_browser_args(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required \
             --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows \
             --disable-background-media-suspend",
        )
        .build()
}

fn show_window(app: &AppHandle) {
    match app.get_webview_window("main") {
        Some(w) => {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
        None => {
            let _ = create_window(app, false);
        }
    }
}

fn quit(app: &AppHandle) {
    app.state::<Shared>().0.lock().unwrap().quitting = true;
    app.exit(0);
}

fn toggle_play(app: &AppHandle) {
    match app.get_webview_window("main") {
        Some(w) => {
            let _ = w.emit("toggle-play", ());
        }
        None => show_window(app),
    }
}

fn ask_close(app: &AppHandle) {
    {
        let state = app.state::<Shared>();
        let mut s = state.0.lock().unwrap();
        if s.asking {
            return;
        }
        s.asking = true;
    }
    let tx = text(app);
    let handle = app.clone();
    let mut dialog = app
        .dialog()
        .message(tx.ask_detail)
        .title(tx.ask_message)
        .buttons(MessageDialogButtons::YesNoCancelCustom(tx.ask_tray.into(), tx.ask_quit.into(), tx.ask_cancel.into()));
    if let Some(w) = app.get_webview_window("main") {
        dialog = dialog.parent(&w);
    }
    dialog.show_with_result(move |result| {
        handle.state::<Shared>().0.lock().unwrap().asking = false;
        let choice = format!("{result:?}");
        let tx = text(&handle);
        if choice.contains(tx.ask_tray) {
            write_setting(&handle, "closeAction", json!("tray"));
            if let Some(w) = handle.get_webview_window("main") {
                let _ = w.hide();
            }
            rebuild_tray(&handle);
        } else if choice.contains(tx.ask_quit) {
            write_setting(&handle, "closeAction", json!("quit"));
            quit(&handle);
        }
    });
}

// ---------- tray ----------
fn rebuild_tray(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    let tx = text(app);
    let (playing, update_version) = {
        let state = app.state::<Shared>();
        let s = state.0.lock().unwrap();
        (s.playing, s.update_version.clone())
    };
    let build = || -> tauri::Result<Menu<tauri::Wry>> {
        let menu = Menu::new(app)?;
        if let Some(v) = &update_version {
            menu.append(&MenuItem::with_id(app, "update", format!("{}{v}", tx.update), true, None::<&str>)?)?;
            menu.append(&PredefinedMenuItem::separator(app)?)?;
        }
        menu.append(&MenuItem::with_id(app, "open", tx.open, true, None::<&str>)?)?;
        menu.append(&MenuItem::with_id(app, "play", if playing { tx.pause } else { tx.play }, true, Some("Ctrl+Alt+P"))?)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        let auto = app.autolaunch().is_enabled().unwrap_or(false);
        menu.append(&CheckMenuItem::with_id(app, "autostart", tx.autostart, true, auto, None::<&str>)?)?;
        let keep = read_settings(app)["closeAction"].as_str() == Some("tray");
        menu.append(&CheckMenuItem::with_id(app, "keep", tx.keep, true, keep, None::<&str>)?)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        menu.append(&MenuItem::with_id(app, "version", format!("{}{}", tx.version, app.package_info().version), false, None::<&str>)?)?;
        menu.append(&MenuItem::with_id(app, "quit", tx.quit, true, None::<&str>)?)?;
        Ok(menu)
    };
    if let Ok(menu) = build() {
        let _ = tray.set_menu(Some(menu));
    }
    let _ = tray.set_tooltip(Some(if playing { "Ambient Sound Mixer — playing" } else { "Ambient Sound Mixer" }));
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_window(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "play" => toggle_play(app),
            "update" => install_update_inner(app),
            "autostart" => {
                let m = app.autolaunch();
                let _ = if m.is_enabled().unwrap_or(false) { m.disable() } else { m.enable() };
                rebuild_tray(app);
            }
            "keep" => {
                let keep = read_settings(app)["closeAction"].as_str() == Some("tray");
                write_setting(app, "closeAction", json!(if keep { "quit" } else { "tray" }));
                rebuild_tray(app);
            }
            "quit" => quit(app),
            _ => {}
        })
        .build(app)?;
    rebuild_tray(app);
    Ok(())
}

// ---------- updates ----------
// Before the installer runs, the version it should bring is saved as `pendingUpdate`.
// The installer closes this app and starts the new one; if the app starts again with an older
// version, the installer stopped part way (couldn't close the app, couldn't write the files...)
// and the user is told, with a way to try again or to download the installer themselves.
// Every step goes to update.log in the app's log folder.

fn update_log(app: &AppHandle, msg: &str) {
    use std::io::Write;
    let Ok(dir) = app.path().app_log_dir() else { return };
    let _ = fs::create_dir_all(&dir);
    let path = dir.join("update.log");
    // Keep it small: start again once it passes 256 KB.
    if fs::metadata(&path).map(|m| m.len() > 256 * 1024).unwrap_or(false) {
        let _ = fs::remove_file(&path);
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let _ = writeln!(f, "[{secs}] v{} {msg}", app.package_info().version);
    }
}

/// `a` is a later version than `b` (numbers only: "0.9.24" > "0.9.3").
fn newer(a: &str, b: &str) -> bool {
    let parse = |v: &str| -> Vec<u64> { v.split(['.', '-', '+']).map(|p| p.parse().unwrap_or(0)).collect() };
    parse(a) > parse(b)
}

/// On start: did the last update go through?
fn check_last_update(app: &AppHandle) {
    let Some(pending) = read_settings(app)["pendingUpdate"].as_str().map(str::to_owned) else { return };
    let current = app.package_info().version.to_string();
    write_setting(app, "pendingUpdate", Value::Null);
    if newer(&pending, &current) {
        update_log(app, &format!("update to v{pending} did not finish: still v{current}"));
        app.state::<Shared>().0.lock().unwrap().update_failed = Some(pending);
    } else {
        update_log(app, &format!("updated from an older version to v{current}"));
    }
}

fn fail_update(app: &AppHandle, version: &str, why: &str) {
    update_log(app, &format!("update to v{version} failed: {why}"));
    write_setting(app, "pendingUpdate", Value::Null);
    {
        let state = app.state::<Shared>();
        let mut s = state.0.lock().unwrap();
        s.quitting = false;
        s.update_version = None;
        s.update_failed = Some(version.to_owned());
    }
    let _ = app.emit("update-failed", version.to_owned());
    rebuild_tray(app);
}

fn install_update_inner(app: &AppHandle) {
    let pending = app.state::<Shared>().0.lock().unwrap().update.take();
    if let Some((update, bytes)) = pending {
        let version = update.version.clone();
        write_setting(app, "pendingUpdate", json!(version));
        update_log(app, &format!("installing v{version} ({} bytes)", bytes.len()));
        app.state::<Shared>().0.lock().unwrap().quitting = true;
        // On success the installer is started and this process exits inside install().
        match update.install(bytes) {
            Ok(()) => app.restart(),
            Err(e) => fail_update(app, &version, &e.to_string()),
        }
    }
}

/// Looks for a new version and downloads it. Returns the version that is ready, if any.
async fn fetch_update(app: &AppHandle) -> Result<Option<String>, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else { return Ok(None) };
    let version = update.version.clone();
    let already = app.state::<Shared>().0.lock().unwrap().update_version.as_deref() == Some(&version);
    if already {
        return Ok(Some(version));
    }
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    {
        let state = app.state::<Shared>();
        let mut s = state.0.lock().unwrap();
        s.update_version = Some(version.clone());
        s.update = Some((update, bytes));
    }
    update_log(app, &format!("downloaded v{version}"));
    let _ = app.emit("update-ready", version.clone());
    rebuild_tray(app);
    Ok(Some(version))
}

fn spawn_update_checks(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            if let Ok(updater) = app.updater() {
                if let Ok(Some(update)) = updater.check().await {
                    let version = update.version.clone();
                    let already = app.state::<Shared>().0.lock().unwrap().update_version.as_deref() == Some(&version);
                    if !already {
                        if let Ok(bytes) = update.download(|_, _| {}, || {}).await {
                            {
                                let state = app.state::<Shared>();
                                let mut s = state.0.lock().unwrap();
                                s.update_version = Some(version.clone());
                                s.update = Some((update, bytes));
                            }
                            let _ = app.emit("update-ready", version);
                            rebuild_tray(&app);
                        }
                    }
                }
            }
            tokio_sleep(UPDATE_CHECK).await;
        }
    });
}
async fn tokio_sleep(d: Duration) {
    // tauri's async runtime is tokio; avoid an extra direct dependency.
    tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await.ok();
}

// ---------- moving over from the Electron app ----------
fn marker(app: &AppHandle, name: &str) -> PathBuf {
    app.path().app_config_dir().unwrap_or_default().join(name)
}

fn migrate_from_electron(app: &AppHandle) {
    // The installer found "start with Windows" on for the Electron app.
    let auto = marker(app, "autostart.migrate");
    if auto.exists() {
        let _ = app.autolaunch().enable();
        let _ = fs::remove_file(auto);
    }
    let done = marker(app, "migrated-from-electron");
    if done.exists() {
        return;
    }
    let Some(dir) = migrate::electron_data_dir().filter(|d| d.exists()) else {
        let _ = fs::create_dir_all(done.parent().unwrap_or(&done));
        let _ = fs::write(&done, "nothing to migrate");
        return;
    };
    // Language and close-button choice, unless already chosen here.
    let old = migrate::read_settings(&dir);
    let mine = read_settings(app);
    for key in ["lang", "closeAction"] {
        if mine[key].is_null() && old[key].is_string() {
            write_setting(app, key, old[key].clone());
        }
    }
    // localStorage: handed to the UI, which confirms with `finish_electron_migration`.
    if let Ok(map) = migrate::read_local_storage(&dir.join("Local Storage").join("leveldb")) {
        if !map.is_empty() {
            app.state::<Shared>().0.lock().unwrap().electron_storage = Some(map);
            return;
        }
    }
    let _ = fs::write(&done, "no localStorage");
}

#[tauri::command]
fn take_electron_storage(state: State<Shared>) -> Option<std::collections::BTreeMap<String, String>> {
    state.0.lock().unwrap().electron_storage.clone()
}
#[tauri::command]
fn finish_electron_migration(app: AppHandle, state: State<Shared>) {
    state.0.lock().unwrap().electron_storage = None;
    let done = marker(&app, "migrated-from-electron");
    let _ = fs::create_dir_all(done.parent().unwrap_or(&done));
    let _ = fs::write(done, "ok");
}

// ---------- commands used by the UI ----------
#[tauri::command]
fn get_system_volume() -> Option<volume::Level> {
    volume::get()
}
#[tauri::command]
fn set_system_volume(volume: f32) -> bool {
    volume::set(volume)
}
#[tauri::command]
fn set_playing(app: AppHandle, state: State<Shared>, playing: bool) {
    state.0.lock().unwrap().playing = playing;
    rebuild_tray(&app);
}
#[tauri::command]
fn set_language(app: AppHandle, lang: String) {
    if (lang == "th" || lang == "en") && read_settings(&app)["lang"].as_str() != Some(&lang) {
        write_setting(&app, "lang", json!(lang));
        rebuild_tray(&app);
    }
}
#[tauri::command]
fn get_update(state: State<Shared>) -> Option<String> {
    state.0.lock().unwrap().update_version.clone()
}
#[tauri::command]
fn install_update(app: AppHandle) {
    install_update_inner(&app);
}
/// The version the last update should have brought, if it didn't.
#[tauri::command]
fn get_update_failed(state: State<Shared>) -> Option<String> {
    state.0.lock().unwrap().update_failed.clone()
}
#[tauri::command]
fn dismiss_update_failed(state: State<Shared>) {
    state.0.lock().unwrap().update_failed = None;
}
/// "Try again": download the update afresh and install it.
/// Returns "installing", "latest" (nothing newer to get) or "error".
#[tauri::command]
async fn retry_update(app: AppHandle) -> String {
    update_log(&app, "retry");
    app.state::<Shared>().0.lock().unwrap().update_failed = None;
    match fetch_update(&app).await {
        Ok(Some(_)) => {
            install_update_inner(&app);
            // Only reached when the installer couldn't be started.
            "error".into()
        }
        Ok(None) => "latest".into(),
        Err(e) => {
            update_log(&app, &format!("retry failed: {e}"));
            "error".into()
        }
    }
}

/// Mini player: the window becomes a small bar that stays on top (bottom-right of the screen),
/// and goes back to its old size, place and maximised state afterwards.
#[tauri::command]
fn set_mini(app: AppHandle, state: State<Shared>, on: bool) {
    let Some(w) = app.get_webview_window("main") else { return };
    if on {
        if state.0.lock().unwrap().mini_restore.is_none() {
            if let (Ok(size), Ok(pos)) = (w.inner_size(), w.outer_position()) {
                let maximized = w.is_maximized().unwrap_or(false);
                state.0.lock().unwrap().mini_restore = Some((size, pos, maximized));
            }
        }
        let _ = w.unmaximize();
        let _ = w.set_min_size(Some(LogicalSize::new(MINI.0, MINI.1)));
        let _ = w.set_size(LogicalSize::new(MINI.0, MINI.1));
        if let Ok(Some(m)) = w.current_monitor() {
            let scale = m.scale_factor();
            let area = m.work_area();
            let (mw, mh) = ((MINI.0 * scale) as i32, (MINI.1 * scale) as i32);
            let margin = (16.0 * scale) as i32;
            let x = area.position.x + area.size.width as i32 - mw - margin;
            let y = area.position.y + area.size.height as i32 - mh - margin;
            let _ = w.set_position(PhysicalPosition::new(x, y));
        }
        let _ = w.set_always_on_top(true);
    } else {
        let _ = w.set_always_on_top(false);
        let _ = w.set_min_size(Some(LogicalSize::new(900.0, 600.0)));
        match state.0.lock().unwrap().mini_restore.take() {
            Some((size, pos, maximized)) => {
                let _ = w.set_size(size);
                let _ = w.set_position(pos);
                if maximized {
                    let _ = w.maximize();
                }
            }
            None => {
                let _ = w.set_size(LogicalSize::new(1280.0, 800.0));
                let _ = w.center();
            }
        }
    }
}
// ---------- music folders (Your Library → Music on this computer) ----------
const MUSIC_EXT: [&str; 9] = ["mp3", "m4a", "aac", "flac", "wav", "ogg", "oga", "opus", "wma"];
const MAX_FILES: usize = 10_000;

#[derive(serde::Serialize)]
struct MusicFile {
    path: String,
    name: String,
    folder: String,
    size: u64,
}

/// The folder picker. None when cancelled.
#[tauri::command]
async fn pick_music_folder(app: AppHandle) -> Option<String> {
    let mut dialog = app.dialog().file();
    if let Some(w) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&w);
    }
    dialog.blocking_pick_folder().and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned())
}

/// The music files in `path` and its subfolders (not following shortcuts), and lets the player
/// read them through the asset protocol. Called again each time the app opens, so the folder is
/// only ever readable while you're using it.
#[tauri::command]
async fn scan_music_folder(app: AppHandle, path: String) -> Result<Vec<MusicFile>, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err("not a folder".into());
    }
    app.asset_protocol_scope().allow_directory(&root, true).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    let mut stack = vec![(root.clone(), 0u8)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for e in entries.flatten() {
            let Ok(kind) = e.file_type() else { continue };
            let p = e.path();
            if kind.is_dir() {
                if depth < 12 {
                    stack.push((p, depth + 1));
                }
                continue;
            }
            if !kind.is_file() {
                continue;
            }
            let ext = p.extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
            if !MUSIC_EXT.contains(&ext.as_str()) {
                continue;
            }
            let folder = p
                .parent()
                .and_then(|d| d.strip_prefix(&root).ok())
                .map(|d| d.to_string_lossy().into_owned())
                .unwrap_or_default();
            out.push(MusicFile {
                name: p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                size: e.metadata().map(|m| m.len()).unwrap_or(0),
                path: p.to_string_lossy().into_owned(),
                folder,
            });
            if out.len() >= MAX_FILES {
                return Ok(out);
            }
        }
    }
    out.sort_by(|a, b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    Ok(out)
}

/// Mini player window size (logical pixels).
/// A card: the video on top at 356 × 200 (YouTube's player must be at least 200 px each way),
/// the song and the buttons below.
const MINI: (f64, f64) = (380.0, 290.0);

pub fn run() {
    let hidden = std::env::args().any(|a| a == "--hidden");

    let mut builder = tauri::Builder::default()
        .manage(Shared(Mutex::new(Inner::default())))
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_window(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build());
    if !cfg!(debug_assertions) {
        builder = builder.plugin(tauri_plugin_localhost::Builder::new(PORT).build());
    }

    builder
        .invoke_handler(tauri::generate_handler![
            set_playing,
            set_language,
            get_update,
            install_update,
            get_update_failed,
            dismiss_update_failed,
            retry_update,
            take_electron_storage,
            finish_electron_migration,
            get_system_volume,
            set_system_volume,
            set_mini,
            pick_music_folder,
            scan_music_folder
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            migrate_from_electron(&handle);
            volume::watch(handle.clone());
            // Fails quietly if another app already owns the combination.
            let _ = app.global_shortcut().on_shortcut(SHORTCUT, |app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    toggle_play(app);
                }
            });
            // Next / previous song from anywhere (in a game, another app). Media keys are left
            // alone so they keep working for other players.
            for (keys, event_name) in [(SHORTCUT_NEXT, "media-next"), (SHORTCUT_PREV, "media-prev")] {
                let _ = app.global_shortcut().on_shortcut(keys, move |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.emit(event_name, ());
                        }
                    }
                });
            }
            setup_tray(&handle)?;
            create_window(&handle, hidden)?;
            if !cfg!(debug_assertions) {
                check_last_update(&handle);
                spawn_update_checks(handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if app.state::<Shared>().0.lock().unwrap().quitting {
                    return;
                }
                api.prevent_close();
                match read_settings(app)["closeAction"].as_str() {
                    Some("quit") => quit(app),
                    Some("tray") => {
                        let _ = window.hide();
                    }
                    _ => ask_close(app),
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building the app")
        .run(|_app, event| {
            // Stay alive in the tray when the last window is hidden/closed.
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
