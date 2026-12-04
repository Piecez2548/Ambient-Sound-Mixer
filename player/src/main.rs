#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// Ambient Sound Mixer — native music player. No WebView, no browser engine:
// Slint (software renderer) for the UI, rodio for audio, ureq for Audius.

mod engine;
mod model;
mod net;
mod store;
mod update;

use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    rc::Rc,
    sync::atomic::Ordering::Relaxed,
    time::{Duration, Instant},
};

use global_hotkey::{
    hotkey::{Code, HotKey, Modifiers},
    GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState,
};
use slint::{ComponentHandle, Image, ModelRc, Rgba8Pixel, SharedPixelBuffer, VecModel};
use tray_icon::{
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
};

use engine::{Cmd, Engine};
use model::{Playlist, Src, Track};
use net::Cover;
use store::Store;

slint::include_modules!();

thread_local! {
    static APP: RefCell<Option<Rc<RefCell<App>>>> = const { RefCell::new(None) };
}

/// Run `f` on the UI thread's app state (all callbacks and worker results go through here).
fn with_app(f: impl FnOnce(&mut App)) {
    APP.with(|a| {
        if let Some(app) = a.borrow().as_ref() {
            if let Ok(mut app) = app.try_borrow_mut() {
                f(&mut app);
            }
        }
    });
}

fn post(f: impl FnOnce(&mut App) + Send + 'static) {
    let _ = slint::invoke_from_event_loop(move || with_app(f));
}

const SLIDE_SPAN: i64 = 4;

/// A stable colour per song, for covers that are missing or still loading.
fn tint(s: &str) -> slint::Color {
    let h = s.chars().fold(0u32, |h, c| (h.wrapping_mul(31).wrapping_add(c as u32)) % 360) as f32;
    // HSL(h, 55%, 38%) -> RGB
    let (sat, l) = (0.55f32, 0.38f32);
    let c = (1.0 - (2.0 * l - 1.0).abs()) * sat;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let (r, g, b) = match (h / 60.0) as u32 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    let m = l - c / 2.0;
    let u = |v: f32| ((v + m) * 255.0).round() as u8;
    slint::Color::from_rgb_u8(u(r), u(g), u(b))
}

/// Spotify-style backdrop from a cover: crop to 16:9, blur heavily, keep it small. The software
/// renderer scales images without smoothing, so the blur must already be in the pixels.
fn backdrop(art: &SharedPixelBuffer<Rgba8Pixel>) -> SharedPixelBuffer<Rgba8Pixel> {
    use image::{imageops, RgbaImage};
    let (w, h) = (art.width(), art.height());
    let src = RgbaImage::from_raw(w, h, art.as_bytes().to_vec()).unwrap_or_else(|| RgbaImage::new(1, 1));
    let ch = (w * 9 / 16).max(1);
    let crop = imageops::crop_imm(&src, 0, (h.saturating_sub(ch)) / 2, w, ch).to_image();
    let small = imageops::resize(&crop, 80, 45, imageops::FilterType::Triangle);
    let small = imageops::blur(&small, 3.0);
    let big = imageops::resize(&small, 320, 180, imageops::FilterType::Triangle);
    let big = imageops::blur(&big, 6.0);
    SharedPixelBuffer::clone_from_slice(big.as_raw(), big.width(), big.height())
}

struct App {
    ui: slint::Weak<AppWindow>,
    engine: Engine,
    st: Store,
    th: bool,
    playing: bool,
    gen: u64,
    loaded_gen: u64,
    handled_end: u64,
    handled_fail: u64,
    fail_streak: usize,
    results: Vec<Track>,
    note: String,
    q_model: Rc<VecModel<TrackItem>>,
    r_model: Rc<VecModel<TrackItem>>,
    p_model: Rc<VecModel<ListItem>>,
    s_model: Rc<VecModel<Slide>>,
    backdrop: Option<(String, SharedPixelBuffer<Rgba8Pixel>)>,
    covers: HashMap<String, Cover>,
    pending: HashSet<String>,
    custom_bg: Option<SharedPixelBuffer<Rgba8Pixel>>,
    hold_progress_until: Instant,
    tray: Option<TrayIcon>,
    play_item: Option<MenuItem>,
    _hotkeys: Option<GlobalHotKeyManager>,
    hotkey_ids: [u32; 4],
    menu_ids: [tray_icon::menu::MenuId; 5],
    update: Option<update::Ready>,
}

fn img(b: Option<&SharedPixelBuffer<Rgba8Pixel>>) -> Image {
    b.map(|b| Image::from_rgba8(b.clone())).unwrap_or_default()
}

fn fmt(s: f64) -> String {
    let s = s.max(0.0) as u64;
    format!("{}:{:02}", s / 60, s % 60)
}

impl App {
    fn ui(&self) -> Option<AppWindow> {
        self.ui.upgrade()
    }

    fn current(&self) -> Option<&Track> {
        self.st.queue.get(self.st.index)
    }

    fn ensure_cover(&mut self, url: &Option<String>) {
        let Some(url) = url else { return };
        if self.covers.contains_key(url) || !self.pending.insert(url.clone()) {
            return;
        }
        let url = url.clone();
        std::thread::spawn(move || {
            let cover = net::fetch_cover(&url);
            post(move |app| {
                app.pending.remove(&url);
                if let Some(c) = cover {
                    if app.covers.len() > 150 {
                        app.covers.clear(); // keep the cache small
                    }
                    app.covers.insert(url, c);
                    app.refresh();
                }
            });
        });
    }

    fn row(&self, t: &Track, active: bool) -> TrackItem {
        let thumb = t.cover.as_ref().and_then(|u| self.covers.get(u)).map(|c| &c.thumb);
        TrackItem { title: t.title.as_str().into(), artist: t.artist.as_str().into(), source: t.source.as_str().into(), thumb: img(thumb), tint: tint(&t.title), active }
    }

    /// The coverflow: up to four songs either side of the current one, farthest first so the
    /// window draws nearer cards (and the current one last) on top.
    fn slides(&self) -> Vec<Slide> {
        let order = (0..=SLIDE_SPAN).rev().flat_map(|a| if a == 0 { vec![0] } else { vec![-a, a] });
        order
            .filter_map(|o| {
                let t = usize::try_from(self.st.index as i64 + o).ok().and_then(|i| self.st.queue.get(i))?;
                let art = t.cover.as_ref().and_then(|u| self.covers.get(u)).map(|c| &c.art);
                Some(Slide { offset: o as i32, art: img(art), tint: tint(&t.title), title: t.title.as_str().into(), artist: t.artist.as_str().into() })
            })
            .collect()
    }

    /// Push everything the window shows. Cheap: lists hold at most a few dozen rows.
    fn refresh(&mut self) {
        let urls: Vec<Option<String>> = (-SLIDE_SPAN..=SLIDE_SPAN)
            .filter_map(|o| usize::try_from(self.st.index as i64 + o).ok().and_then(|i| self.st.queue.get(i)))
            .map(|t| t.cover.clone())
            .chain(self.st.queue.iter().map(|t| t.cover.clone()))
            .chain(self.results.iter().map(|t| t.cover.clone()))
            .collect();
        for u in urls {
            self.ensure_cover(&u);
        }

        let q: Vec<TrackItem> = self.st.queue.iter().enumerate().map(|(i, t)| self.row(t, i == self.st.index)).collect();
        self.q_model.set_vec(q);
        let cur_id = self.current().map(|t| t.id.clone());
        let r: Vec<TrackItem> = self.results.iter().map(|t| self.row(t, Some(&t.id) == cur_id.as_ref())).collect();
        self.r_model.set_vec(r);
        let p: Vec<ListItem> = self.st.playlists.iter().map(|p| ListItem { name: p.name.as_str().into(), count: p.tracks.len() as i32 }).collect();
        self.p_model.set_vec(p);

        let Some(ui) = self.ui() else { return };
        self.s_model.set_vec(self.slides());
        ui.set_playing(self.playing);
        let cur = self.current();
        ui.set_has_current(cur.is_some());
        let t = cur.map(|t| tint(&t.title)).unwrap_or(slint::Color::from_rgb_u8(26, 28, 40));
        ui.set_now_tint(t);
        ui.set_bg_tint(t);
        ui.set_now_thumb(img(cur.and_then(|t| t.cover.as_ref()).and_then(|u| self.covers.get(u)).map(|c| &c.thumb)));
        ui.set_repeat_mode(self.st.repeat as i32);
        ui.set_now_title(cur.map(|t| t.title.as_str()).unwrap_or("").into());
        ui.set_now_artist(cur.map(|t| t.artist.as_str()).unwrap_or("").into());
        ui.set_liked(cur.map(|t| self.st.liked.contains(&t.id)).unwrap_or(false));
        ui.set_volume(self.st.volume);
        ui.set_repeat_text(match (self.st.repeat, self.th) {
            (0, true) => "วนซ้ำ: ปิด",
            (1, true) => "วนซ้ำ: ทั้งหมด",
            (_, true) => "วนซ้ำ: เพลงเดียว",
            (0, false) => "Repeat: off",
            (1, false) => "Repeat: all",
            (_, false) => "Repeat: one",
        }
        .into());
        ui.set_note(self.note.as_str().into());

        // Backdrop: the user's picture (sharp), else the current cover blurred, else a colour wash.
        // Only the current song's blurred backdrop is kept (320x180, ~230 KB).
        let cover_url = cur.and_then(|t| t.cover.clone()).filter(|u| self.covers.contains_key(u));
        if let Some(url) = cover_url.as_ref().filter(|u| self.backdrop.as_ref().map(|(k, _)| k) != Some(*u)) {
            let b = backdrop(&self.covers[url].art);
            self.backdrop = Some((url.clone(), b));
        }
        if let Some(b) = &self.custom_bg {
            ui.set_bg(Image::from_rgba8(b.clone()));
            ui.set_has_bg(true);
        } else if let (Some(url), Some((k, b))) = (&cover_url, &self.backdrop) {
            ui.set_has_bg(url == k);
            ui.set_bg(Image::from_rgba8(b.clone()));
        } else {
            ui.set_has_bg(false);
        }
        ui.set_custom_bg(self.custom_bg.is_some());
        if let Some(item) = &self.play_item {
            item.set_text(match (self.playing, self.th) {
                (true, true) => "หยุดชั่วคราว",
                (false, true) => "เล่น",
                (true, false) => "Pause",
                (false, false) => "Play",
            });
        }
        if let Some(tray) = &self.tray {
            let _ = tray.set_tooltip(Some(match self.current() {
                Some(t) if self.playing => format!("{} — {}", t.title, t.artist),
                _ => "Ambient Sound Mixer".to_string(),
            }));
        }
    }

    fn save(&self) {
        self.st.save();
    }

    // ---- playback ----
    fn play_current(&mut self, play: bool) {
        let Some(t) = self.current().cloned() else { return };
        self.gen += 1;
        self.loaded_gen = self.gen;
        self.playing = play;
        self.engine.send(Cmd::Load { gen: self.gen, src: t.src.clone(), play });
        self.hold_progress_until = Instant::now();
        self.save();
        self.refresh();
    }

    fn set_playing(&mut self, p: bool) {
        if self.st.queue.is_empty() {
            return;
        }
        if p && self.loaded_gen == 0 {
            return self.play_current(true); // first play after start-up: load lazily
        }
        self.playing = p;
        self.engine.send(if p { Cmd::Play } else { Cmd::Pause });
        self.refresh();
    }

    fn toggle_play(&mut self) {
        self.set_playing(!self.playing);
    }

    fn next(&mut self, auto: bool) {
        let n = self.st.queue.len();
        if n == 0 {
            return;
        }
        if auto && self.st.repeat == 2 {
            return self.play_current(true);
        }
        if self.st.index + 1 < n {
            self.st.index += 1;
        } else if self.st.repeat == 1 || !auto {
            self.st.index = 0;
        } else {
            self.playing = false;
            self.engine.send(Cmd::Pause);
            return self.refresh();
        }
        self.play_current(true);
    }

    fn prev(&mut self) {
        if self.engine.shared.pos_ms.load(Relaxed) > 3000 {
            self.engine.send(Cmd::Seek(0.0));
            return;
        }
        let n = self.st.queue.len();
        if n == 0 {
            return;
        }
        self.st.index = if self.st.index > 0 { self.st.index - 1 } else { n - 1 };
        self.play_current(true);
    }

    fn duration(&self) -> f64 {
        let d = self.engine.shared.dur_ms.load(Relaxed) as f64 / 1000.0;
        if d > 0.0 { d } else { self.current().and_then(|t| t.duration).unwrap_or(0.0) }
    }

    fn tick(&mut self) {
        let sh = self.engine.shared.clone();
        if sh.ended_gen.load(Relaxed) == self.gen && self.gen != 0 && self.handled_end != self.gen && self.playing {
            self.handled_end = self.gen;
            self.fail_streak = 0;
            self.next(true);
        }
        if sh.failed_gen.load(Relaxed) == self.gen && self.gen != 0 && self.handled_fail != self.gen {
            self.handled_fail = self.gen;
            self.fail_streak += 1;
            if self.fail_streak < self.st.queue.len().clamp(1, 5) {
                self.next(true); // skip tracks that can't be loaded
            } else {
                self.playing = false;
                self.fail_streak = 0;
                self.refresh();
            }
        }
        if Instant::now() >= self.hold_progress_until {
            let (pos, dur) = (sh.pos_ms.load(Relaxed) as f64 / 1000.0, self.duration());
            if let Some(ui) = self.ui() {
                ui.set_time_text(format!("{} / {}", fmt(pos), fmt(dur)).into());
                ui.set_progress(if dur > 0.0 { (pos / dur) as f32 } else { 0.0 });
            }
        }
        // Tray menu, tray click and global hotkeys.
        while let Ok(e) = MenuEvent::receiver().try_recv() {
            let id = e.id;
            if id == self.menu_ids[0] {
                self.show_window();
            } else if id == self.menu_ids[1] {
                self.toggle_play();
            } else if id == self.menu_ids[2] {
                self.next(false);
            } else if id == self.menu_ids[3] {
                self.prev();
            } else if id == self.menu_ids[4] {
                let _ = slint::quit_event_loop();
            }
        }
        while let Ok(e) = TrayIconEvent::receiver().try_recv() {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                self.show_window();
            }
        }
        while let Ok(e) = GlobalHotKeyEvent::receiver().try_recv() {
            if e.state != HotKeyState::Pressed {
                continue;
            }
            let [a, b, c, d] = self.hotkey_ids;
            if e.id == a || e.id == b {
                self.toggle_play();
            } else if e.id == c {
                self.next(false);
            } else if e.id == d {
                self.prev();
            }
        }
    }

    fn show_window(&self) {
        if let Some(ui) = self.ui() {
            let _ = ui.show();
            ui.window().set_minimized(false);
        }
    }

    // ---- queue / library ----
    fn play_index(&mut self, i: usize) {
        if i < self.st.queue.len() {
            self.st.index = i;
            self.play_current(true);
        }
    }

    fn play_result(&mut self, i: usize) {
        if i < self.results.len() {
            self.st.queue = self.results.clone();
            self.st.index = i;
            self.play_current(true);
        }
    }

    fn add_result(&mut self, i: usize) {
        if let Some(t) = self.results.get(i).cloned() {
            if !self.st.queue.iter().any(|q| q.id == t.id) {
                self.st.queue.push(t);
                self.save();
                self.refresh();
            }
        }
    }

    fn jump(&mut self, offset: i64) {
        if let Ok(i) = usize::try_from(self.st.index as i64 + offset) {
            self.play_index(i);
        }
    }

    fn shuffle(&mut self) {
        let n = self.st.queue.len();
        if n < 2 {
            return;
        }
        let cur = self.st.queue.remove(self.st.index);
        // Fisher–Yates with a clock-seeded xorshift: enough for a playlist shuffle.
        let mut x = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(88172645463325252) | 1;
        for i in (1..self.st.queue.len()).rev() {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            self.st.queue.swap(i, (x % (i as u64 + 1)) as usize);
        }
        self.st.queue.insert(0, cur);
        self.st.index = 0;
        self.save();
        self.refresh();
    }

    fn clear(&mut self) {
        self.st.queue.clear();
        self.st.index = 0;
        self.playing = false;
        self.loaded_gen = 0;
        self.gen += 1;
        self.engine.send(Cmd::Load { gen: self.gen, src: Src::Local(String::new()), play: false });
        self.save();
        self.refresh();
    }

    fn save_queue(&mut self) {
        if self.st.queue.is_empty() {
            return;
        }
        let name = format!("{} {}", if self.th { "เพลย์ลิสต์" } else { "Playlist" }, self.st.playlists.len() + 1);
        self.st.playlists.push(Playlist { name, tracks: self.st.queue.clone() });
        self.save();
        self.refresh();
    }

    fn load_playlist(&mut self, i: usize) {
        if let Some(p) = self.st.playlists.get(i) {
            self.st.queue = p.tracks.clone();
            self.st.index = 0;
            if !self.st.queue.is_empty() {
                self.play_current(true);
            }
            if let Some(ui) = self.ui() {
                ui.set_tab(0);
            }
        }
    }

    fn delete_playlist(&mut self, i: usize) {
        if i < self.st.playlists.len() {
            self.st.playlists.remove(i);
            self.save();
            self.refresh();
        }
    }

    fn set_results(&mut self, r: Result<Vec<Track>, String>) {
        match r {
            Ok(v) => {
                self.note = if v.is_empty() { (if self.th { "ไม่พบเพลง" } else { "No songs found." }).into() } else { String::new() };
                self.results = v;
            }
            Err(_) => {
                self.results.clear();
                self.note = (if self.th { "เชื่อมต่อ Audius ไม่ได้" } else { "Could not reach Audius." }).into();
            }
        }
        self.refresh();
    }

    fn fetch(&mut self, job: impl FnOnce() -> Result<Vec<Track>, String> + Send + 'static) {
        self.note = (if self.th { "กำลังโหลด…" } else { "Loading…" }).into();
        self.results.clear();
        self.refresh();
        std::thread::spawn(move || {
            let r = job();
            post(move |app| app.set_results(r));
        });
    }

    fn add_local(&mut self, paths: Vec<std::path::PathBuf>) {
        let was_empty = self.st.queue.is_empty();
        for p in paths {
            let path = p.to_string_lossy().to_string();
            let title = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| path.clone());
            let id = format!("file:{path}");
            if self.st.queue.iter().any(|t| t.id == id) {
                continue;
            }
            self.st.queue.push(Track { id, title, artist: (if self.th { "ไฟล์ในเครื่อง" } else { "Local file" }).into(), cover: None, src: Src::Local(path), duration: None, source: "File".into() });
        }
        if was_empty && !self.st.queue.is_empty() {
            self.st.index = 0;
            self.play_current(true);
        } else {
            self.save();
            self.refresh();
        }
        if let Some(ui) = self.ui() {
            ui.set_tab(0);
        }
    }

    fn set_bg_path(&mut self, path: Option<String>) {
        self.custom_bg = path.as_ref().and_then(|p| {
            let img = image::open(p).ok()?.thumbnail(1280, 800);
            let rgba = img.to_rgba8();
            Some(SharedPixelBuffer::clone_from_slice(rgba.as_raw(), rgba.width(), rgba.height()))
        });
        self.st.bg_path = if self.custom_bg.is_some() { path } else { None };
        self.refresh();
    }

    fn change_bg(&mut self, path: Option<String>) {
        self.set_bg_path(path);
        self.save();
    }
}

fn is_thai() -> bool {
    if std::env::args().any(|a| a == "--lang=en") {
        return false;
    }
    if std::env::args().any(|a| a == "--lang=th") {
        return true;
    }
    #[cfg(windows)]
    {
        let mut buf = [0u16; 85];
        // SAFETY: buffer is LOCALE_NAME_MAX_LENGTH (85) wide chars as the API requires.
        let n = unsafe { windows_sys::Win32::Globalization::GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
        if n > 0 {
            return String::from_utf16_lossy(&buf[..(n as usize).saturating_sub(1)]).to_lowercase().starts_with("th");
        }
    }
    false
}

fn open_mixer() {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    let mut candidates = vec![];
    if let Some(dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())) {
        candidates.push(dir.join("ambient-sound-mixer.exe"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        candidates.push(std::path::Path::new(&local).join("Ambient Sound Mixer").join("ambient-sound-mixer.exe"));
    }
    if let Some(exe) = candidates.into_iter().find(|p| p.exists()) {
        let _ = std::process::Command::new(exe).spawn();
    } else {
        // Not installed: the web version does the same job.
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", "https://ambient-sound-mixer-lake.vercel.app"])
            .creation_flags(NO_WINDOW)
            .spawn();
    }
}

/// winit only sets the small window icon; give the taskbar / Alt+Tab the big one from the
/// icon embedded in the .exe (resource id 1). Runs once, as soon as our window exists.
#[cfg(windows)]
fn taskbar_icon() {
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, WPARAM},
        System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentProcessId},
        UI::WindowsAndMessaging::*,
    };
    static DONE: AtomicBool = AtomicBool::new(false);
    if DONE.load(Ordering::Relaxed) {
        return;
    }
    unsafe extern "system" fn each(hwnd: HWND, _: LPARAM) -> i32 {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid != GetCurrentProcessId() || SendMessageW(hwnd, WM_GETICON, ICON_SMALL as WPARAM, 0) == 0 {
            return 1;
        }
        let module = GetModuleHandleW(std::ptr::null());
        let (cx, cy) = (GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON));
        let icon = LoadImageW(module, 1 as _, IMAGE_ICON, cx, cy, LR_DEFAULTCOLOR);
        if !icon.is_null() {
            SendMessageW(hwnd, WM_SETICON, ICON_BIG as WPARAM, icon as LPARAM);
            DONE.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        0
    }
    unsafe {
        EnumWindows(Some(each), 0);
    }
}
#[cfg(not(windows))]
fn taskbar_icon() {}

fn main() {
    let ui = AppWindow::new().expect("window");
    let th = is_thai();
    let st = Store::load();

    let q_model = Rc::new(VecModel::<TrackItem>::default());
    let r_model = Rc::new(VecModel::<TrackItem>::default());
    let p_model = Rc::new(VecModel::<ListItem>::default());
    let s_model = Rc::new(VecModel::<Slide>::default());
    ui.set_slides(ModelRc::from(s_model.clone()));
    ui.set_queue(ModelRc::from(q_model.clone()));
    ui.set_results(ModelRc::from(r_model.clone()));
    ui.set_playlists(ModelRc::from(p_model.clone()));
    ui.set_th(th);
    ui.set_panel_open(st.panel_open);

    // Tray icon + menu.
    let t = |th_s: &'static str, en: &'static str| if th { th_s } else { en };
    let m_open = MenuItem::new(t("เปิดเครื่องเล่นเพลง", "Open player"), true, None);
    let m_play = MenuItem::new(t("เล่น", "Play"), true, None);
    let m_next = MenuItem::new(t("เพลงถัดไป", "Next"), true, None);
    let m_prev = MenuItem::new(t("เพลงก่อนหน้า", "Previous"), true, None);
    let m_quit = MenuItem::new(t("ออกจากแอป", "Quit"), true, None);
    let menu = Menu::new();
    let _ = menu.append_items(&[&m_open, &m_play, &m_next, &m_prev, &PredefinedMenuItem::separator(), &m_quit]);
    let menu_ids = [m_open.id().clone(), m_play.id().clone(), m_next.id().clone(), m_prev.id().clone(), m_quit.id().clone()];
    let tray = image::load_from_memory(include_bytes!("../icon.png")).ok().and_then(|i| {
        let i = i.to_rgba8();
        let icon = tray_icon::Icon::from_rgba(i.as_raw().clone(), i.width(), i.height()).ok()?;
        TrayIconBuilder::new().with_menu(Box::new(menu)).with_menu_on_left_click(false).with_tooltip("Ambient Sound Mixer").with_icon(icon).build().ok()
    });

    // Global hotkeys: Ctrl+Alt+P and the keyboard's media keys.
    let hk = GlobalHotKeyManager::new().ok();
    let keys = [
        HotKey::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP),
        HotKey::new(None, Code::MediaPlayPause),
        HotKey::new(None, Code::MediaTrackNext),
        HotKey::new(None, Code::MediaTrackPrevious),
    ];
    if let Some(h) = &hk {
        for k in &keys {
            let _ = h.register(*k); // quietly skipped if another app owns it
        }
    }
    let hotkey_ids = [keys[0].id(), keys[1].id(), keys[2].id(), keys[3].id()];

    let engine = Engine::new();
    engine.send(Cmd::Volume(st.volume));
    let bg_path = st.bg_path.clone();
    let app = Rc::new(RefCell::new(App {
        ui: ui.as_weak(),
        engine,
        st,
        th,
        playing: false,
        gen: 0,
        loaded_gen: 0,
        handled_end: 0,
        handled_fail: 0,
        fail_streak: 0,
        results: vec![],
        note: (if th { "ค้นหาเพลง หรือกด “มาแรง”" } else { "Search for songs, or tap “Trending”." }).into(),
        q_model,
        r_model,
        p_model,
        s_model,
        backdrop: None,
        covers: HashMap::new(),
        pending: HashSet::new(),
        custom_bg: None,
        hold_progress_until: Instant::now(),
        tray,
        play_item: Some(m_play),
        _hotkeys: hk,
        hotkey_ids,
        menu_ids,
        update: None,
    }));
    APP.with(|a| *a.borrow_mut() = Some(app));

    // Look for a newer player release shortly after start, then every 6 hours.
    if update::install_dir().is_some() {
        std::thread::spawn(|| {
            std::thread::sleep(Duration::from_secs(15));
            loop {
                if let Some(ready) = update::check() {
                    post(move |a| {
                        if let Some(ui) = a.ui.upgrade() {
                            ui.set_update_text(
                                (if a.th { format!("อัปเดตพร้อม v{} · ติดตั้ง", ready.version) } else { format!("Update ready v{} · Install", ready.version) }).into(),
                            );
                        }
                        a.update = Some(ready);
                    });
                    break;
                }
                std::thread::sleep(Duration::from_secs(6 * 3600));
            }
        });
    }
    ui.on_install_update(|| {
        with_app(|a| {
            let (Some(ready), Some(dir)) = (a.update.as_ref(), update::install_dir()) else { return };
            if update::apply(&ready.installer, &dir) {
                a.save();
                a.tray = None; // remove the tray icon now, not when Windows notices
                // The installer waits for us to exit, then reopens the new version.
                let _ = slint::quit_event_loop();
                std::process::exit(0);
            }
        })
    });

    ui.on_toggle_play(|| with_app(|a| a.toggle_play()));
    ui.on_next(|| with_app(|a| a.next(false)));
    ui.on_prev(|| with_app(|a| a.prev()));
    ui.on_play_index(|i| with_app(|a| a.play_index(i as usize)));
    ui.on_play_result(|i| with_app(|a| a.play_result(i as usize)));
    ui.on_add_result(|i| with_app(|a| a.add_result(i as usize)));
    ui.on_jump(|o| with_app(|a| a.jump(o as i64)));
    ui.on_shuffle(|| with_app(|a| a.shuffle()));
    ui.on_clear_queue(|| with_app(|a| a.clear()));
    ui.on_save_queue(|| with_app(|a| a.save_queue()));
    ui.on_load_playlist(|i| with_app(|a| a.load_playlist(i as usize)));
    ui.on_delete_playlist(|i| with_app(|a| a.delete_playlist(i as usize)));
    ui.on_search(|q| {
        let q = q.trim().to_string();
        if !q.is_empty() {
            with_app(|a| a.fetch(move || net::search(&q)));
        }
    });
    ui.on_trending(|| with_app(|a| a.fetch(net::trending)));
    ui.on_open_mixer(open_mixer);
    ui.on_panel_toggled(|open| {
        with_app(|a| {
            if a.st.panel_open != open {
                a.st.panel_open = open;
                a.save();
            }
        })
    });
    ui.on_cycle_repeat(|| {
        with_app(|a| {
            a.st.repeat = (a.st.repeat + 1) % 3;
            a.save();
            a.refresh();
        })
    });
    ui.on_toggle_like(|| {
        with_app(|a| {
            if let Some(id) = a.current().map(|t| t.id.clone()) {
                if let Some(p) = a.st.liked.iter().position(|x| *x == id) {
                    a.st.liked.remove(p);
                } else {
                    a.st.liked.push(id);
                }
                a.save();
                a.refresh();
            }
        })
    });
    ui.on_seek(|f| {
        with_app(|a| {
            let dur = a.duration();
            if dur > 0.0 {
                a.engine.send(Cmd::Seek(f as f64 * dur));
                a.hold_progress_until = Instant::now() + Duration::from_millis(400);
                if let Some(ui) = a.ui() {
                    ui.set_progress(f);
                    ui.set_time_text(format!("{} / {}", fmt(f as f64 * dur), fmt(dur)).into());
                }
            }
        })
    });
    ui.on_set_volume(|v| {
        with_app(|a| {
            a.st.volume = v;
            a.engine.send(Cmd::Volume(v));
            if let Some(ui) = a.ui() {
                ui.set_volume(v);
            }
        })
    });
    // File dialogs run outside the state borrow (they pump messages while open).
    ui.on_pick_files(|| {
        if let Some(files) = rfd::FileDialog::new().add_filter("Audio", &["mp3", "flac", "ogg", "wav", "m4a", "aac"]).pick_files() {
            with_app(|a| a.add_local(files));
        }
    });
    ui.on_pick_bg(|| {
        if let Some(f) = rfd::FileDialog::new().add_filter("Image", &["png", "jpg", "jpeg"]).pick_file() {
            with_app(|a| a.change_bg(Some(f.to_string_lossy().to_string())));
        }
    });
    ui.on_reset_bg(|| with_app(|a| a.change_bg(None)));

    // Closing the window while music plays keeps it playing from the tray; otherwise quit.
    ui.window().on_close_requested(|| {
        let playing = APP.with(|a| a.borrow().as_ref().and_then(|a| a.try_borrow().ok().map(|a| a.playing)).unwrap_or(false));
        if !playing {
            let _ = slint::quit_event_loop();
        }
        slint::CloseRequestResponse::HideWindow
    });

    let timer = slint::Timer::default();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(150), || {
        taskbar_icon();
        with_app(|a| a.tick())
    });

    with_app(|a| {
        a.set_bg_path(bg_path);
        a.refresh();
        // First run: start with today's trending songs instead of an empty screen.
        if a.st.queue.is_empty() {
            std::thread::spawn(|| {
                if let Ok(list) = net::trending() {
                    post(move |a| {
                        if a.st.queue.is_empty() {
                            a.st.queue = list.into_iter().take(20).collect();
                            a.st.index = 0;
                            a.save();
                            a.refresh();
                        }
                    });
                }
            });
        }
    });
    if !std::env::args().any(|a| a == "--hidden") {
        ui.show().expect("show");
    }
    slint::run_event_loop_until_quit().expect("event loop");
    with_app(|a| a.save());
}
