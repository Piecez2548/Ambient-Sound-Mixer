// Audio engine on its own thread: downloads/decodes one track at a time with rodio.
// Only the current track lives in memory.
use std::{
    fs::File,
    io::{BufReader, Cursor},
    sync::{
        atomic::{AtomicU64, Ordering::Relaxed},
        mpsc::{channel, Receiver, Sender},
        Arc,
    },
    thread,
    time::Duration,
};

use rodio::{Decoder, DeviceSinkBuilder, Player, Source};

use crate::{model::Src, net};

pub enum Cmd {
    Load { gen: u64, src: Src, play: bool },
    Loaded { gen: u64, bytes: Vec<u8> },
    Failed { gen: u64 },
    Play,
    Pause,
    Seek(f64),
    Volume(f32),
}

#[derive(Default)]
pub struct Shared {
    pub pos_ms: AtomicU64,
    pub dur_ms: AtomicU64,
    /// Generation whose playback reached its end / failed to load.
    pub ended_gen: AtomicU64,
    pub failed_gen: AtomicU64,
    /// Generation that is currently ready to play.
    pub ready_gen: AtomicU64,
}

pub struct Engine {
    tx: Sender<Cmd>,
    pub shared: Arc<Shared>,
}

impl Engine {
    pub fn new() -> Engine {
        let (tx, rx) = channel();
        let shared = Arc::new(Shared::default());
        let (tx2, sh2) = (tx.clone(), shared.clone());
        thread::spawn(move || run(rx, tx2, sh2));
        Engine { tx, shared }
    }
    pub fn send(&self, c: Cmd) {
        let _ = self.tx.send(c);
    }
}

fn run(rx: Receiver<Cmd>, tx: Sender<Cmd>, shared: Arc<Shared>) {
    let sink = DeviceSinkBuilder::open_default_sink().ok();
    let mut player: Option<Player> = None;
    let mut gen = 0u64;
    let mut want_play = false;
    let mut volume = 0.8f32;

    macro_rules! start {
        ($source:expr) => {{
            match (Decoder::try_from($source), sink.as_ref()) {
                (Ok(dec), Some(s)) => {
                    let dur = dec.total_duration().map(|d| d.as_millis() as u64).unwrap_or(0);
                    shared.dur_ms.store(dur, Relaxed);
                    let p = Player::connect_new(s.mixer());
                    p.set_volume(volume);
                    if !want_play {
                        p.pause();
                    }
                    p.append(dec);
                    player = Some(p);
                    shared.ready_gen.store(gen, Relaxed);
                }
                _ => shared.failed_gen.store(gen, Relaxed),
            }
        }};
    }

    loop {
        match rx.recv_timeout(Duration::from_millis(120)) {
            Ok(Cmd::Load { gen: g, src, play }) => {
                gen = g;
                want_play = play;
                if let Some(p) = player.take() {
                    p.stop();
                }
                shared.pos_ms.store(0, Relaxed);
                shared.dur_ms.store(0, Relaxed);
                match src {
                    Src::Local(path) => match File::open(&path) {
                        Ok(f) => start!(BufReader::new(f)),
                        Err(_) => shared.failed_gen.store(gen, Relaxed),
                    },
                    Src::Remote(url) => {
                        let tx = tx.clone();
                        thread::spawn(move || match net::get_bytes(&url, 80 * 1024 * 1024) {
                            Ok(bytes) if !bytes.is_empty() => {
                                let _ = tx.send(Cmd::Loaded { gen: g, bytes });
                            }
                            _ => {
                                let _ = tx.send(Cmd::Failed { gen: g });
                            }
                        });
                    }
                }
            }
            Ok(Cmd::Loaded { gen: g, bytes }) if g == gen => start!(Cursor::new(bytes)),
            Ok(Cmd::Failed { gen: g }) if g == gen => shared.failed_gen.store(gen, Relaxed),
            Ok(Cmd::Play) => {
                want_play = true;
                if let Some(p) = &player {
                    p.play();
                }
            }
            Ok(Cmd::Pause) => {
                want_play = false;
                if let Some(p) = &player {
                    p.pause();
                }
            }
            Ok(Cmd::Seek(s)) => {
                if let Some(p) = &player {
                    let _ = p.try_seek(Duration::from_secs_f64(s.max(0.0)));
                }
            }
            Ok(Cmd::Volume(v)) => {
                volume = v;
                if let Some(p) = &player {
                    p.set_volume(v);
                }
            }
            Ok(_) => {}
            Err(_) => {}
        }
        if let Some(p) = &player {
            shared.pos_ms.store(p.get_pos().as_millis() as u64, Relaxed);
            if p.empty() && shared.ready_gen.load(Relaxed) == gen {
                shared.ended_gen.store(gen, Relaxed);
            }
        }
    }
}

