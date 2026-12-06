// The UI is served from http://localhost:47821 (YouTube embeds need a real origin), and Tauri
// treats such pages as remote content: they may only call app commands that are listed here
// and allowed in capabilities/default.json.
const COMMANDS: &[&str] = &[
    "set_playing",
    "set_language",
    "get_update",
    "install_update",
    "take_electron_storage",
    "finish_electron_migration",
    "get_system_volume",
    "set_system_volume",
    "set_mini",
    "pick_music_folder",
    "scan_music_folder",
];

fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("failed to run tauri-build");
}
