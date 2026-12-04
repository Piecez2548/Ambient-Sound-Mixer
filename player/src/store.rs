// Tiny JSON file in %APPDATA%: queue, volume, likes, playlists. No database, no background service.
use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};

use crate::model::{Playlist, Track};

#[derive(Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    pub queue: Vec<Track>,
    pub index: usize,
    pub volume: f32,
    pub repeat: u8, // 0 off, 1 all, 2 one
    pub liked: Vec<String>,
    pub playlists: Vec<Playlist>,
    pub bg_path: Option<String>,
    /// Playlists / queue panel shown (toggled with its buttons).
    pub panel_open: bool,
}

impl Default for Store {
    fn default() -> Self {
        Store { queue: vec![], index: 0, volume: 0.8, repeat: 1, liked: vec![], playlists: vec![], bg_path: None, panel_open: true }
    }
}

fn path() -> PathBuf {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    base.join("AmbientSoundMixer").join("player.json")
}

impl Store {
    pub fn load() -> Store {
        fs::read_to_string(path()).ok().and_then(|s| serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()).unwrap_or_default()
    }
    pub fn save(&self) {
        let p = path();
        if let Some(dir) = p.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if let Ok(s) = serde_json::to_string(self) {
            let _ = fs::write(p, s);
        }
    }
}
