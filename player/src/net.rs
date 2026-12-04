use std::{io::Read, sync::OnceLock, time::Duration};

use serde::Deserialize;
use slint::{Rgba8Pixel, SharedPixelBuffer};

use crate::model::{Src, Track};

const API: &str = "https://api.audius.co/v1";
const APP: &str = "ambient_sound_mixer";

fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(8))
            .timeout_read(Duration::from_secs(25))
            .user_agent("AmbientSoundMixer/0.1")
            .build()
    })
}

pub fn get_bytes(url: &str, limit: u64) -> Result<Vec<u8>, String> {
    let resp = agent().get(url).call().map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    resp.into_reader().take(limit).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf)
}

// ---------- Audius: free, ad-free, public API ----------
#[derive(Deserialize)]
struct Artwork {
    #[serde(rename = "150x150")]
    small: Option<String>,
    #[serde(rename = "480x480")]
    medium: Option<String>,
}
#[derive(Deserialize)]
struct User {
    name: String,
}
#[derive(Deserialize)]
struct ATrack {
    id: String,
    title: String,
    duration: Option<f64>,
    is_streamable: Option<bool>,
    artwork: Option<Artwork>,
    user: User,
}
#[derive(Deserialize)]
struct Reply {
    data: Vec<ATrack>,
}

fn fetch_list(path: &str) -> Result<Vec<Track>, String> {
    let sep = if path.contains('?') { '&' } else { '?' };
    let url = format!("{API}{path}{sep}app_name={APP}");
    let reply: Reply = agent().get(&url).call().map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string())?;
    Ok(reply
        .data
        .into_iter()
        .filter(|t| t.is_streamable != Some(false))
        .map(|t| Track {
            id: format!("audius:{}", t.id),
            title: t.title,
            artist: t.user.name,
            cover: t.artwork.and_then(|a| a.medium.or(a.small)),
            src: Src::Remote(format!("{API}/tracks/{}/stream?app_name={APP}", t.id)),
            duration: t.duration,
            source: "Audius".into(),
        })
        .collect())
}

pub fn search(q: &str) -> Result<Vec<Track>, String> {
    let enc: String = q
        .bytes()
        .flat_map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => vec![b as char],
            _ => format!("%{b:02X}").chars().collect(),
        })
        .collect();
    fetch_list(&format!("/tracks/search?query={enc}&limit=30"))
}

pub fn trending() -> Result<Vec<Track>, String> {
    fetch_list("/tracks/trending?limit=30")
}

// ---------- covers: decoded once into three small sizes, so memory stays tiny ----------
#[derive(Clone)]
pub struct Cover {
    pub thumb: SharedPixelBuffer<Rgba8Pixel>, // 64px, list rows
    pub art: SharedPixelBuffer<Rgba8Pixel>,   // 200px, slider
    pub bg: SharedPixelBuffer<Rgba8Pixel>,    // 24px, scaled up = blurred backdrop
}

fn to_buf(img: &image::DynamicImage) -> SharedPixelBuffer<Rgba8Pixel> {
    let rgba = img.to_rgba8();
    SharedPixelBuffer::clone_from_slice(rgba.as_raw(), rgba.width(), rgba.height())
}

pub fn make_cover(bytes: &[u8]) -> Option<Cover> {
    let img = image::load_from_memory(bytes).ok()?;
    let square = |size: u32, f: image::imageops::FilterType| img.resize_to_fill(size, size, f);
    Some(Cover {
        thumb: to_buf(&square(64, image::imageops::FilterType::Triangle)),
        art: to_buf(&square(200, image::imageops::FilterType::Triangle)),
        bg: to_buf(&square(24, image::imageops::FilterType::Triangle)),
    })
}

pub fn fetch_cover(url: &str) -> Option<Cover> {
    make_cover(&get_bytes(url, 6 * 1024 * 1024).ok()?)
}
