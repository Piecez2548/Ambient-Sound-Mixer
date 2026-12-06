// The Tauri app. On Windows it's the full desktop shell (desktop.rs: tray, shortcuts, updates,
// mini player, music folders); on Android it's just the web app in a window.
#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
mod migrate;
#[cfg(desktop)]
mod volume;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    desktop::run();
    #[cfg(mobile)]
    mobile::run();
}

#[cfg(mobile)]
mod mobile {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    pub fn run() {
        tauri::Builder::default()
            .plugin(tauri_plugin_opener::init())
            .setup(|app| {
                WebviewWindowBuilder::new(app, "main", WebviewUrl::default()).build()?;
                Ok(())
            })
            .run(tauri::generate_context!())
            .expect("error while running the app");
    }
}
