// One-time move from the Electron app (v0.7.x and older) to this Tauri app.
//
// The installer's pre-install hook uninstalls the Electron app but keeps its data folder
// (%APPDATA%\Ambient Sound Mixer). On first run we copy what the user had:
//  - localStorage (sounds, volumes, presets, player queue...) from Chromium's LevelDB,
//    handed to the UI once, which writes it into this webview's localStorage before rendering;
//  - settings.json (language, what the close button does);
//  - "start with Windows", if the installer found it switched on.
use std::{collections::BTreeMap, fs, path::{Path, PathBuf}};

use serde_json::Value;

/// Electron served the UI from this origin; its localStorage keys are prefixed with it.
const ELECTRON_ORIGIN: &str = "http://127.0.0.1:47821";

pub fn electron_data_dir() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("APPDATA")?).join("Ambient Sound Mixer"))
}

/// Read every localStorage entry the Electron app stored for its origin.
pub fn read_local_storage(leveldb_dir: &Path) -> Result<BTreeMap<String, String>, String> {
    // Work on a copy: never touch the original files, and never trip over a LOCK.
    let tmp = std::env::temp_dir().join(format!("asm-ls-{}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(leveldb_dir).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name();
        if name != "LOCK" && entry.path().is_file() {
            fs::copy(entry.path(), tmp.join(&name)).map_err(|e| e.to_string())?;
        }
    }
    let result = read_db(&tmp);
    let _ = fs::remove_dir_all(&tmp);
    result
}

fn read_db(dir: &Path) -> Result<BTreeMap<String, String>, String> {
    use rusty_leveldb::{LdbIterator, Options, DB};
    let opts = Options { create_if_missing: false, ..Default::default() };
    let mut db = DB::open(dir, opts).map_err(|e| e.to_string())?;
    let mut it = db.new_iter().map_err(|e| e.to_string())?;
    // Chromium key: "_" + origin + "\0" + (1 = Latin-1 | 0 = UTF-16LE) + key bytes.
    // Value: the same one-byte encoding marker, then the string.
    let prefix = format!("_{ELECTRON_ORIGIN}\0").into_bytes();
    let mut out = BTreeMap::new();
    while it.advance() {
        let Some((k, v)) = it.current() else { continue };
        let Some(rest) = k.strip_prefix(prefix.as_slice()) else { continue };
        if let (Some(key), Some(value)) = (decode(rest), decode(&v)) {
            out.insert(key, value);
        }
    }
    Ok(out)
}

fn decode(b: &[u8]) -> Option<String> {
    let (&tag, body) = b.split_first()?;
    match tag {
        1 => Some(body.iter().map(|&c| c as char).collect()), // Latin-1
        0 => {
            let units: Vec<u16> = body.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            String::from_utf16(&units).ok()
        }
        _ => None,
    }
}

/// Language and close-button choice from the Electron app's settings.json.
pub fn read_settings(dir: &Path) -> Value {
    fs::read_to_string(dir.join("settings.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
}

#[cfg(test)]
mod tests {
    // ASM_TEST_LEVELDB=<path to a copy of "Local Storage\leveldb"> cargo test -- --nocapture
    #[test]
    fn reads_electron_local_storage() {
        let Ok(dir) = std::env::var("ASM_TEST_LEVELDB") else { return };
        let map = super::read_local_storage(std::path::Path::new(&dir)).unwrap();
        for (k, v) in &map {
            println!("{k} = {} chars", v.chars().count());
        }
        assert!(!map.is_empty());
    }
}
