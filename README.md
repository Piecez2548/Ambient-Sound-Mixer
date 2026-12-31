# Ambient Sound Mixer

Mix ambient sounds pulled from YouTube (rain, thunder, cafe, waves, forest…), set a volume for each sound plus a master volume, and set a sleep timer (it fades out over the last 30 seconds). Runs on the web and as a Windows app, with a Spotify-style music player built in.

- **Web:** https://ambient-sound-mixer-lake.vercel.app (Vercel auto-deploys from `main`)
- **Windows:** download the installer from [Releases](https://github.com/Piecez2548/Ambient-Sound-Mixer/releases/latest). The app updates itself when a new release is published.

## Development

```bash
npm install
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Web at http://localhost:5173 |
| `npm run tauri:dev` | Windows app (Tauri) with hot reload |
| `npm run tauri:build` | Build the Windows app and its installer |
| `npm run release` | Build, then collect the release files into `release/` |
| `npm test` | Unit tests (Vitest): song-name splitting, CSV import, YouTube matching, Autoplay picks, the queue, cloud sync |

You don't need an API key locally: the app calls the search API on the production deployment.

## How it works

- **Each sound** has a search query (`src/data/sounds.ts`). The app asks `api/search` for long, embeddable videos, picks the first result, and plays it in a hidden YouTube IFrame Player, one player per sound, looping forever.
- **Built-in videos**: every sound and template card ships a default video (`DEFAULT_VIDEOS` / `imageVideoId`), so normal use spends no search quota. Searching is only needed for new videos.
- **Share**: the Share button copies a link with the whole mix packed into the URL hash (`#mix=…`: sounds, volumes, master, chosen videos, YouTube-added sounds). Opening it loads the mix paused. There's no server or database involved (`src/lib/share.ts`).
- **Focus timer** (Pomodoro): focus and break blocks with their own lengths and mixes. The mix switches and a soft Web Audio chime plays at each change, with a desktop notification if allowed (`src/state/useRoutines.ts`).
- **Wake-up alarm**: plays a chosen mix at a set time, fading in from silence over N minutes, once or every day. It needs the page (or the Windows app) running and the device awake. It still rings up to 30 minutes late if the device was asleep or the tab was throttled.
- **Natural variation** (✨ chip): each sound's volume drifts gently below its set level along two slow sine waves (periods of 11–80 s, seeded by the sound id). Thunder and wind swing the most. The slider's bright part shows the live level.
- **Thai / English**: everything is translated (`src/i18n.tsx`), including sound and template names and the Windows tray menu and close dialog. Thai is the default when the browser language is Thai or the timezone is Asia/Bangkok, English otherwise. Switch with the globe button in the title bar; the choice is remembered.
- **Request limits** (`api/_limit.ts`, counted per address in the same Redis): new YouTube searches 15 a minute and 60 a day; charts, playable checks and playlist imports 30 a minute and 300 a day; new sync copies 3 an hour and 10 a day. Cached answers and updates to an existing sync copy are never counted. Over the limit the answer is 429 with `Retry-After`. If Redis is unreachable, requests go through.
- **Cloud sync** (cloud button in the title bar): no accounts. One device turns sync on and gets a 20-character sync code (about 100 bits); other devices enter it, or scan the QR code or open the link (`#sync=…`, which asks before connecting). The code never leaves the devices. From it the browser derives an id (SHA-256) and an AES-GCM key, so `api/sync.ts` only stores ciphertext under a hash, in Upstash Redis. Each setting carries its last-change time and the newer one wins; when a device joins, personal templates and YouTube sounds are combined. Writes are compare-and-set on a revision number, so two devices can't overwrite each other. Syncs the music library (liked songs, playlists, recently played), the current mix and volumes, templates, YouTube sounds, chosen videos, focus/alarm settings, natural variation and language. Play/pause stays per device. When a device joins (or first syncs after an update that added something to sync), liked songs, playlists, templates and YouTube sounds are combined rather than replaced. If a huge library would go past the server's 900,000-character limit, listening history is left out first. Pushes 1.5 s after a change and checks every 45 s while visible and on focus. Joining an unknown code is refused rather than creating a new space. If one device deletes the cloud copy, the others notice and stop syncing.
- **Lower for music** (chip in the mixer): while the music player is playing, the ambient sounds drop to a chosen share of their volume (5–80%, 35% to start; the slider appears once it's on) and come back over about a second and a half when the music stops. Off by default (`asm:duck`, `asm:duckLevel`).
- **Max volume** (gauge button next to the master volume): a ceiling on how loud the app can get, 20–100%. The final volume is sound × master × limit, so with the limit at 60 full sliders play at 60% of YouTube's maximum. Saved per device and not synced, since headphones and speakers need different ceilings.
- **Version number**: shown at the bottom of the Sync window (`Windows app v0.7.1` / `web v0.7.1`), as a tooltip on the app name in the title bar, and as a greyed-out line in the tray menu. It's read from `package.json` at build time (`__APP_VERSION__` in `vite.config.ts`), so it can't drift from the release.
- **Now playing**: each sound row shows the channel and video it's playing; click it to open the video on YouTube.
- **Installable (PWA)**: `public/manifest.webmanifest` + `public/sw.js` (network-first app-shell cache; never caches `/api/`). On a phone: browser menu → *Add to Home screen* / *Install app*. The service worker isn't registered in the Windows app or the dev server.
- **`api/search.ts`** is a Vercel Function that holds the YouTube Data API key (`YOUTUBE_API_KEY` in the Vercel project's Environment Variables, as a Secret. Vercel won't store `VITE_`-prefixed names as secrets). Each answered query is remembered for 30 days in Redis (the same Upstash store cloud sync uses; key `asm:search:v1:<duration>:<max>:<query>`), so every visitor shares one result, it survives deploys (Vercel's CDN cache is wiped by each one, so that only adds 7 days on top), and it still works after the day's quota (10,000 units/day, 100 per search) is used up. If Redis is down or not configured the function just asks YouTube. Responses carry `X-Search-Cache: redis | miss`. Requests from websites other than this app are refused.
- If a video won't play (the owner blocks embedding, error 101/150), the app skips to the next search result automatically.
- **Click a sound's icon** in the left panel to choose a different video, or search for a new one.
- **Create your own**: add sounds from the library, search YouTube and add any video as a sound, or save the current mix as your own template.
- Each browser also caches results in localStorage (7 days; 30 days for card images).

### Windows app (Tauri)

The Windows app is a [Tauri 2](https://tauri.app) shell (`src-tauri/`) around the same React UI, rendered by the system's WebView2 instead of a bundled Chromium. The installer is about 2.5 MB (the Electron one was about 120 MB).

- Serves the built UI from `http://localhost:47821` (`tauri-plugin-localhost`) instead of a custom scheme, because YouTube embeds won't play without a real http origin and Referer. Tauri treats that as remote content, so the commands the UI may call are listed in `src-tauri/build.rs` and allowed in `src-tauri/capabilities/default.json`.
- The window is frameless: the UI's title bar has its own minimise, maximise and close buttons and is the drag area.
- The first time you close the window it asks: **Keep playing in tray** or **Quit**. The answer is remembered (`closeAction` in `settings.json` in `%APPDATA%\local.ambient-sound-mixer`). Change it from the tray menu's *Keep playing when the window is closed* checkbox. The tray menu also has Play/Pause, **Start with Windows** (starts hidden in the tray), and Quit.
- **Ctrl+Alt+P** (play/pause) and **Ctrl+Alt+→ / ←** (next / previous song) work from anywhere, even in a game or with the window hidden, and act on whichever mode is open. A shortcut another app already uses is skipped silently. The keyboard's media keys are left alone, so they keep working for other players.
- Drag and drop inside the page (reordering the queue, dropping a CSV file) needs Tauri's own file-drop handler off (`disable_drag_drop_handler` in `lib.rs`).
- Updates (`tauri-plugin-updater`): checks `latest.json` on the latest GitHub release at startup and every 6 hours, downloads in the background, verifies it against the minisign public key in `tauri.conf.json`, then shows an **Update ready** button in the title bar and a *Restart to update* tray item. The private key lives outside the repo (`TAURI_SIGNING_PRIVATE_KEY`).
- **Moving from the Electron app (v0.7.x)**: the Electron app's updater reads `latest.yml`, which v0.8.0+ releases also publish, pointing at the Tauri installer. The installer's pre-install hook (`src-tauri/windows/hooks.nsh`) closes and silently uninstalls the Electron app (keeping its data folder) and carries over *Start with Windows*. On first run the app copies the Electron app's localStorage (read from its LevelDB, `src-tauri/src/migrate.rs`) and `settings.json`, so mixes, volumes, templates and sync settings come along, and it opens in the mixer.
- The installer isn't code-signed, so Windows SmartScreen shows "Windows protected your PC" the first time: click **More info → Run anyway**.

### Music player (native) — retired

`player/` is a separate, native music player written in Rust (Slint + rodio, about 40 MB of RAM). It is **no longer developed**: it can only play Audius and local files (YouTube songs need YouTube's own player, which lives in the main app), and the main app's Music player mode has everything it had and more. The code stays here for reference; no new `player-v*` releases are made. Old installs keep working.

## Music player

The **Music player** mode works like Spotify: Home (recently played, popular in Thailand, Audius trending, your playlists), Search, Your Library (Liked Songs, playlists, the queue), a song menu (Play next, Add to queue, Add to playlist, Like), drag-to-reorder, and a Now Playing view with time-synced lyrics.

- **Sources.** YouTube (almost every song), Audius (free, ad-free, mostly independent music) and your own music files. A Spotify playlist or album can be imported as a list of songs: Spotify gives names, not audio, so each song is matched to its YouTube video when it plays (`src/lib/music.ts`, preferring a video of about the same length).
- **YouTube songs** play in YouTube's own embedded player, kept visible as YouTube's rules require: in the Now Playing card, the Now Playing view, the Library sidebar, or a small corner player (`src/lib/videoHost.ts` lays one player over whichever of those is on screen). YouTube may show its own ads in it.
- **`api/music.ts`** (Vercel Function): `?q=` searches YouTube's Music category and adds durations (101 quota units per new search, so search runs on Enter), `?chart=TH` is YouTube's popular music chart (1 unit), `?spotify=` reads a playlist or album. Answers are cached in Redis (searches 30 days, chart 6 hours, Spotify 1 hour).
- **Importing playlists** (Import playlist button): a **CSV file** (from [Exportify](https://exportify.app) with a free Spotify account, TuneMyMusic, Soundiiz or a spreadsheet; read in the browser by `parsePlaylistCsv`), a **pasted list** ("Artist - Song" per line), a public **YouTube / YouTube Music playlist** (`api/music.ts?ytlist=`, about 1 quota unit per 50 songs, plays without matching), or a **Spotify link**. The Spotify link needs `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` in Vercel, and Spotify only lets Premium accounts create the app that gives them; without them the dialog points to the CSV tab.
- **Lyrics** come from [LRCLIB](https://lrclib.net) (free, no key), timed to the song's audio release. On Now Playing they show as subtitles, line by line with a karaoke-style sweep (`src/components/music/LiveLyrics.tsx`). A music video often runs longer than the recording (an opening scene), so: in the Cards and Background picture styles the app plays the song's **audio version** instead (an upload of the same song by the same artist within 4 s of the lyrics' length, `findAudioVersion`); in the Music video style it keeps the video and takes the extra length as an intro. Switching style carries on from the same point in the song. The app can't listen to YouTube's audio (the player is cross-origin), so this goes by lengths, not voices. YouTube's own captions are switched off while the lyrics show. **Translate** (under the subtitles) adds each line in the app's language below the one being sung (`src/lib/translate.ts`): the lyrics text goes to Google Translate's free web endpoint, and to [MyMemory](https://mymemory.translated.net) when Google doesn't answer (that one has a small daily limit). Translations of the last 30 songs are kept on the device.
- **Now Playing styles** (Customize panel): **Cards** (a coverflow of the queue), **Music video** (large, with a full-screen mode and film-style subtitles), and **Background picture** (your own picture, cropped to the window's shape and sharpened before it's saved, lyrics in the middle).
- **Side panels**: Your Library on the left and Customize on the right open when the mouse reaches the screen's edge (a thin bar marks each) and close when it leaves; the pin keeps one open beside the page. Customize has the style, subtitles, Autoplay, the picture, a sleep timer, the mini player and the keyboard shortcuts.
- **Autoplay**: when the queue runs out, more songs by the same artist mixed with what's popular in Thailand (no hour-long compilations, nothing just heard). **Artist pages** open from any artist name.
- **Volume**: the player's volume is the app's own (`asm:player:volume`, 80 to start). The slider and ↑/↓ never touch Windows' master volume, and Windows' volume keys never move the slider.
- **Sleep timer** (Customize): stops the music at a set time or at the end of the song; a timed one fades the music out over its last 30 seconds.
- **Mini player** (Windows app): the window becomes a small always-on-top bar in the corner (`set_mini` in `lib.rs`).
- Songs fade in (1.5 s) and out (4 s). Keyboard: Space, Ctrl+→/←, →/←, ↑/↓, L, R, / and ? (the list), by physical key so they work with a Thai layout.
- **Phones**: a tab bar at the bottom (Now playing, Home, Search, Your Library) with the player bar above it.
- **Performance**: the playback position lives in a small store (`usePlayerTime`) so only the seek bar, time and lyrics redraw twice a second, and the video layer only measures the page while something is moving.

## Checking the built-in videos

YouTube videos disappear or get embedding turned off. `npm run check:videos` checks every built-in sound video and template cover without an API key: oEmbed for existence and embedding, plus the watch page's player status for sound videos. It exits 1 if anything is broken.

The **Check built-in videos** GitHub workflow runs it every Monday at 02:00 UTC, whenever the data files change, and on demand from the Actions tab. If something breaks, it opens an issue labelled `broken-video`, which GitHub emails to you. It updates that issue on later runs and closes it once everything works again. YouTube walls GitHub's servers off from watch pages, so the weekly run relies on oEmbed alone. Run `npm run check:videos` locally for the full check, which also catches ended live streams and age gates.

## Releasing a new version

1. Bump `version` in `package.json` (the Tauri app reads it from there).
2. Set `TAURI_SIGNING_PRIVATE_KEY` to the updater key (file path or contents) and run `npm run release`.
3. Create a GitHub release tagged `v<version>`, marked Latest, with the three files from `release/`: the installer, `latest.json` and `latest.yml`. Installed apps pick it up within 6 hours.

The retired native player had its own releases (`player-v<version>`, never marked Latest); there are no new ones.

## Cloud sync storage

Vercel project → **Storage** → **Create Database** → **Upstash for Redis** (free plan) → connect it to this project. That adds `KV_REST_API_URL` / `KV_REST_API_TOKEN`, which `api/sync.ts` reads (`UPSTASH_REDIS_REST_URL` / `_TOKEN` also work). Redeploy afterwards. Without them the sync endpoint answers 503 and the app says cloud sync isn't set up.

## API key restrictions

In Google Cloud Console → Credentials:
- API restrictions: YouTube Data API v3
- Website restrictions: `https://ambient-sound-mixer-lake.vercel.app/*` only. The function sends this as its Referer; the browser never calls Google directly.
