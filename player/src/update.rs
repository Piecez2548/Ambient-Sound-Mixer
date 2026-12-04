// Self-update from GitHub Releases. Player releases are tagged `player-vX.Y.Z` (the mixer app
// keeps the plain `vX.Y.Z` tags and the "Latest" flag, so the two never mix).
//
// Flow, same idea as the mixer app: check quietly in the background, download the installer,
// verify its SHA-256 against the digest GitHub publishes, then show an "Update ready" button.
// Nothing installs until the user clicks it.
use std::{
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};

use serde::Deserialize;
use sha2::{Digest, Sha256};

const RELEASES: &str = "https://api.github.com/repos/Piecez2548/Ambient-Sound-Mixer/releases?per_page=30";
const TAG_PREFIX: &str = "player-v";

pub struct Ready {
    pub version: String,
    pub installer: PathBuf,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    digest: Option<String>,
}

fn parse(v: &str) -> Option<(u32, u32, u32)> {
    let mut it = v.trim().split('.').map(|p| p.parse::<u32>().ok());
    Some((it.next()??, it.next()??, it.next()??))
}

pub fn current_version() -> String {
    // AMBIENT_PLAYER_PRETEND_VERSION lets a test install act as an older build.
    std::env::var("AMBIENT_PLAYER_PRETEND_VERSION").unwrap_or_else(|_| env!("CARGO_PKG_VERSION").to_string())
}

/// Only an installed copy updates itself (the installer leaves uninstall.exe next to the exe);
/// a dev build run from target/ never does.
pub fn install_dir() -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    dir.join("uninstall.exe").exists().then_some(dir)
}

fn log(msg: &str) {
    let p = std::env::temp_dir().join("ambient-player-update.log");
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
        let _ = writeln!(f, "{msg}");
    }
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(30))
        .user_agent(concat!("AmbientPlayer/", env!("CARGO_PKG_VERSION")))
        .build()
}

/// Returns a downloaded, verified installer for a newer version, if there is one.
pub fn check() -> Option<Ready> {
    let result = check_inner();
    match &result {
        Ok(Some(r)) => log(&format!("update {} ready at {}", r.version, r.installer.display())),
        Ok(None) => log(&format!("up to date ({})", current_version())),
        Err(e) => log(&format!("update check failed: {e}")),
    }
    result.ok().flatten()
}

fn check_inner() -> Result<Option<Ready>, String> {
    let current = parse(&current_version()).ok_or("bad current version")?;
    let releases: Vec<Release> = agent()
        .get(RELEASES)
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| e.to_string())?
        .into_json()
        .map_err(|e| e.to_string())?;

    let best = releases
        .into_iter()
        .filter(|r| !r.draft && !r.prerelease)
        .filter_map(|r| {
            let v = parse(r.tag_name.strip_prefix(TAG_PREFIX)?)?;
            let asset = r.assets.into_iter().find(|a| a.name.ends_with("-setup.exe"))?;
            Some((v, asset))
        })
        .max_by_key(|(v, _)| *v);
    let Some((v, asset)) = best else { return Ok(None) };
    if v <= current {
        return Ok(None);
    }
    let version = format!("{}.{}.{}", v.0, v.1, v.2);

    // GitHub publishes a sha256 for every release asset; refuse anything without one.
    let want = asset.digest.as_deref().and_then(|d| d.strip_prefix("sha256:")).ok_or("asset has no sha256 digest")?.to_ascii_lowercase();
    if !asset.browser_download_url.starts_with("https://github.com/") {
        return Err("unexpected download host".into());
    }

    let dir = std::env::temp_dir().join("AmbientPlayerUpdate");
    let _ = std::fs::create_dir_all(&dir);
    let file = dir.join(&asset.name);
    // Already downloaded on an earlier check?
    if std::fs::read(&file).map(|b| hex(&Sha256::digest(&b)) == want).unwrap_or(false) {
        return Ok(Some(Ready { version, installer: file }));
    }

    let bytes = crate::net::get_bytes(&asset.browser_download_url, 64 * 1024 * 1024)?;
    let got = hex(&Sha256::digest(&bytes));
    if got != want {
        return Err(format!("sha256 mismatch: got {got}, want {want}"));
    }
    std::fs::write(&file, &bytes).map_err(|e| e.to_string())?;
    Ok(Some(Ready { version, installer: file }))
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Start the installer silently into our own folder; it closes this app, updates, and reopens it.
pub fn apply(installer: &Path, dir: &Path) -> bool {
    use std::os::windows::process::CommandExt;
    // NSIS wants /D= last and unquoted, even with spaces in the path, so it goes in raw.
    let ok = std::process::Command::new(installer).args(["/S", "/RELAUNCH"]).raw_arg(format!("/D={}", dir.display())).spawn().is_ok();
    log(&format!("apply {} -> {}: {ok}", installer.display(), dir.display()));
    ok
}
