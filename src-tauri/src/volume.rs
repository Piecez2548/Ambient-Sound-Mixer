// Windows master volume (the one the volume keys and the taskbar slider change), so the music
// player's volume slider and Windows' are one and the same.
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use windows::Win32::{
    Media::Audio::{eConsole, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator},
    System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
};

#[derive(Clone, Copy, PartialEq, Serialize)]
pub struct Level {
    /// 0.0 – 1.0
    pub volume: f32,
    pub muted: bool,
}

fn endpoint() -> windows::core::Result<IAudioEndpointVolume> {
    unsafe {
        // Fine to call repeatedly; a thread that is already set up just gets S_FALSE.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
        device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
    }
}

fn read(ep: &IAudioEndpointVolume) -> windows::core::Result<Level> {
    unsafe { Ok(Level { volume: ep.GetMasterVolumeLevelScalar()?, muted: ep.GetMute()?.as_bool() }) }
}

pub fn get() -> Option<Level> {
    read(&endpoint().ok()?).ok()
}

pub fn set(volume: f32) -> bool {
    let Ok(ep) = endpoint() else { return false };
    unsafe {
        // Dragging the slider up while muted should be heard.
        if volume > 0.0 && ep.GetMute().map(|m| m.as_bool()).unwrap_or(false) {
            let _ = ep.SetMute(false, std::ptr::null());
        }
        ep.SetMasterVolumeLevelScalar(volume.clamp(0.0, 1.0), std::ptr::null()).is_ok()
    }
}

#[cfg(test)]
mod tests {
    // Reads the real Windows volume and writes the same value back (nothing audible changes).
    #[test]
    fn reads_and_writes_master_volume() {
        let before = super::get().expect("read volume");
        println!("volume {:.2} muted {}", before.volume, before.muted);
        if !before.muted {
            assert!(super::set(before.volume));
        }
        let after = super::get().unwrap();
        assert!((after.volume - before.volume).abs() < 0.01);
    }
}

/// Tell the UI whenever the Windows volume changes (volume keys, taskbar, another app).
/// Polls a few times a second: one COM call, cheaper than a notification-callback object.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut ep: Option<IAudioEndpointVolume> = None;
        let mut fetched = Instant::now();
        let mut last: Option<Level> = None;
        loop {
            // Pick up a new default device (headphones plugged in, etc.) every few seconds.
            if ep.is_none() || fetched.elapsed() > Duration::from_secs(4) {
                ep = endpoint().ok();
                fetched = Instant::now();
            }
            if let Some(level) = ep.as_ref().and_then(|e| read(e).ok()) {
                if last != Some(level) {
                    last = Some(level);
                    let _ = app.emit("system-volume", level);
                }
            } else {
                ep = None;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    });
}
