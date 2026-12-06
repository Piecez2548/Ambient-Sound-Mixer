import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { primaryArtist } from '../../lib/music';
import { Check, GripVertical, Heart, ListEnd, ListPlus, ListStart, MoreHorizontal, Music, Plus, Radio, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { Player, Track } from '../../state/usePlayer';
import type { Library } from '../../state/useLibrary';

// ---------- text ----------
const EN = {
  now: 'Now playing', home: 'Home', search: 'Search', library: 'Your Library', queue: 'Queue', playlists: 'Playlists',
  liked: 'Liked Songs', likedEmpty: 'Songs you like appear here. Tap the heart on any song.', recent: 'Recently played',
  likedEmptyTitle: 'Songs you like will appear here', listEmptyTitle: 'This playlist is empty',
  listEmpty: 'Find songs, then use ⋯ → Add to playlist.', findSongs: 'Find songs', browseHome: 'Browse popular songs',
  fade: 'Fade in / out', fadeNote: 'Each song fades in at the start and out at the end', sec: '{n} s',
  sleep: 'Sleep timer', sleepEnd: 'End of song', min: '{n} min', sleepLeft: 'Stops in {m} min', sleepAtEnd: 'Stops after this song',
  mini: 'Mini player', miniNote: 'A small window that stays on top', miniExit: 'Back to the full window',
  subsTiming: 'Subtitle timing (this video)', subsEarlier: 'Subtitles too late: show them sooner', subsLater: 'Subtitles too early: show them later',
  subsAuto: 'Auto', subsAutoNote: 'Back to the automatic timing (allows for a music video’s intro)', secShort: 's',
  pinPanel: 'Keep open',
  subsMvMismatch: 'This music video isn’t the same length as the song, so the subtitles can’t be timed by themselves.',
  subsTapHint: 'Tap the button the moment this line starts:', subsTap: 'Singing starts now', subsResync: 'Re-time subtitles', subsShift: 'How far the subtitles are shifted for this video',
  radio: 'Song radio', radioNote: 'Play this song, then more like it',
  stats: 'Your month in music', statsPlays: '{n} plays', statsTime: '{h} h {m} min listened', statsTopSongs: 'Most played', statsTopArtists: 'Top artists',
  statsTimes: '{n}×', statsEmpty: 'Listen to a few songs and your month in music shows up here.',
  customize: 'Customize', hideCustomize: 'Hide Customize', subsNote: 'Lyrics on Now Playing, in time with the song',
  bgNoteAuto: 'No picture yet: the colours of the song playing show instead.',
  bgNoteOwn: 'Your picture fills the background. Remove it to use the song’s colours.',
  bgChange: 'Change picture', bgRemove: 'Remove picture', cropTitle: 'Crop your picture',
  cropHint: 'Drag to move it, zoom with the slider or the mouse wheel. The frame is the shape of your window.',
  cropZoom: 'Zoom', cropApply: 'Use this picture', cropSharp: 'Sharpness', cropWorking: 'Working…',
  cropSharpNote: 'Crisps the edges, which helps a slightly soft photo look sharp',
  cropSmall: 'The part you’ve chosen is {w} × {h} pixels and your screen is {s} wide, so it will look softer. Zoom out or pick a bigger picture for the sharpest result.', mvFull: 'Full screen', mvExit: 'Exit full screen',
  subs: 'Subtitles (lyrics on Now Playing)', subsOn: 'Show lyrics as subtitles', subsOff: 'Hide the subtitles',
  mute: 'Mute', unmute: 'Unmute',
  nowStyle: 'Now Playing style', nowStyles: { cards: 'Cards', video: 'Music video', image: 'Background picture' } as Record<'cards' | 'video' | 'image', string>,
  more: 'More options', clearLiked: 'Remove all liked songs', clearLikedConfirm: 'Remove all {n} songs from Liked Songs?',
  on: 'On', off: 'Off', autoplay: 'Autoplay', autoplayNote: 'When the queue ends, keep playing similar songs', artist: 'Artist',
  artistLoading: 'Finding songs by this artist…', artistNone: 'No songs found for this artist.', openArtist: 'Go to artist',
  shortcuts: 'Keyboard shortcuts',
  keys: [
    ['Space', 'Play / pause'], ['Ctrl + →', 'Next song'], ['Ctrl + ←', 'Previous song'], ['→ / ←', 'Forward / back 5 seconds'],
    ['↑ / ↓', 'Volume up / down'], ['L', 'Like the song'], ['R', 'Repeat mode'], ['/', 'Search'], ['[ / ]', 'Music video subtitles you timed: sooner / later by 0.5s'], ['?', 'This list'],
    ['Ctrl + Alt + P / → / ←', 'From any app (Windows app): play / pause, next, previous'],
  ] as [string, string][],
  chart: 'Popular in Thailand', chartNote: 'Top music videos on YouTube in Thailand', audiusTrending: 'Trending on Audius',
  yourPlaylists: 'Your playlists', greeting: ['Good morning', 'Good afternoon', 'Good evening'],
  searchPlaceholder: 'What do you want to listen to?', all: 'All', youtube: 'YouTube', audius: 'Audius',
  sharePlaylist: 'Share this playlist', shareTitle: 'Share playlist', shareQrHint: 'Scan with your phone to open this playlist', shareTooLongQr: 'This playlist is too long for a QR code: send the link instead.', copyLink: 'Copy link', copied: 'Copied', sharedTitle: 'A playlist was shared with you', importAdd: 'Add to Your Library', notNow: 'Not now', andMore: 'and {n} more', undo: 'Undo', deleteTitle: 'Delete this playlist?', deleteBody: '“{n}” and its {c} songs will be removed from Your Library.', deleted: 'Deleted “{n}”', likedCleared: 'Removed {n} liked songs', removeAll: 'Remove all', merged: 'Added {n} songs to “{p}”', dedupe: 'Remove duplicate songs', deduped: 'Removed {n} duplicate songs', importSame: 'You already have this playlist: “{name}”', openExisting: 'Open it', importCopy: 'Add a copy', mergeInto: 'Or add the songs to…', mergeAdd: 'Add {n} songs', mergeNone: 'It has them all', linkCopied: 'Link copied: whoever opens it gets this playlist', shareSkipped: '{n} of your own files can’t be shared',
  recentSearches: 'Recent searches', clearRecent: 'Clear', remove: 'Remove',
  searchHint: 'Press Enter to search YouTube and Audius.', searchQuota: 'Each new YouTube search uses part of a small daily allowance shared by everyone, so search runs when you press Enter.',
  topResult: 'Top result', songs: 'Songs', noResults: 'Nothing found for “{q}”.', searching: 'Searching…',
  ytError: 'YouTube: {e}', audiusError: 'Audius isn’t reachable right now.',
  playNext: 'Play next', addQueue: 'Add to queue', addPlaylist: 'Add to playlist', newPlaylist: 'New playlist', like: 'Add to Liked Songs',
  unlike: 'Remove from Liked Songs', removeFromPlaylist: 'Remove from this playlist', removeFromQueue: 'Remove from queue',
  play: 'Play', shuffle: 'Shuffle', pause: 'Pause', rename: 'Rename', delete: 'Delete playlist', deleteConfirm: 'Delete “{n}”?',
  playlistName: 'Playlist name', songsCount: '{n} songs', playlist: 'Playlist', fromSpotify: 'Imported from Spotify',
  create: 'Create playlist', importSpotify: 'Import playlist', addFiles: 'Add music files', clear: 'Clear', saveQueue: 'Save as playlist',
  queueEmpty: 'The queue is empty. Play something from Home or Search.', nextUp: 'Next up',
  importTitle: 'Import a playlist', importCsv: 'CSV file', importText: 'Paste a list', importYoutube: 'YouTube playlist',
  importEmpty: 'No songs found in that.',
  csvHelp: 'From Spotify with a free account: open exportify.app, sign in with Spotify, and press Export next to a playlist. Files from TuneMyMusic, Soundiiz or a spreadsheet work too (a title column, ideally an artist column). Each song is matched to its YouTube video when it plays.',
  csvDrop: 'Drop the CSV file here, or click to choose it',
  csvToLiked: 'Put the songs in Liked Songs (automatic for a file named “liked”)',
  textLabel: 'Songs, one per line', textHelp: 'Write “Artist - Song” on each line (numbering is fine). Each song is matched to its YouTube video when it plays.',
  ytLabel: 'YouTube or YouTube Music playlist link', ytHelp: 'Public or unlisted playlists (the link contains “list=”). Songs play straight away; no matching needed.',
  spotifyTitle: 'Import a Spotify playlist', spotifyLabel: 'Spotify playlist or album link',
  spotifyHelp: 'In Spotify: … → Share → Copy link. Your own and other people’s public playlists work; playlists made by Spotify itself (Today’s Top Hits, Daily Mix…) can’t be read by apps. Each song is matched to its YouTube video when it plays. Needs the site’s Spotify app keys, which Spotify only gives to Premium accounts.',
  importing: 'Importing…', import: 'Import', cancel: 'Cancel', spotifyNotSetUp: 'Spotify links can’t be imported yet: Spotify only gives app keys to Premium accounts. Use the CSV file tab instead (works with a free account).',
  lyrics: 'Lyrics', noLyrics: 'No lyrics found for this song.', lyricsLoading: 'Looking for lyrics…', lyricsSource: 'Lyrics: LRCLIB',
  close: 'Close', nowPlayingView: 'Now Playing view', finding: 'Finding this song on YouTube…', source: 'Source', duration: 'Time', title: 'Title',
  ytNote: 'YouTube songs play in YouTube’s own player, which may show YouTube’s ads.',
  bg: 'Background', bgAuto: 'Follow the song', bgPick: 'Choose image', settings: 'Background settings', full: 'Full screen',
  showPanel: 'Show Your Library', hidePanel: 'Hide Your Library', repeatOne: 'Repeat one', repeatAll: 'Repeat all', repeatOff: 'Repeat off',
  nothing: 'Nothing playing', loadingStart: 'Loading songs…', localFile: 'Local file', volume: 'Volume',
};
type Text = typeof EN;
const TH: Text = {
  now: 'กำลังเล่น', home: 'หน้าแรก', search: 'ค้นหา', library: 'คลังของคุณ', queue: 'คิว', playlists: 'เพลย์ลิสต์',
  liked: 'เพลงที่ถูกใจ', likedEmpty: 'กดรูปหัวใจที่เพลงไหนก็ได้ เพลงนั้นจะมาอยู่ตรงนี้', recent: 'เล่นล่าสุด',
  likedEmptyTitle: 'เพลงที่คุณถูกใจจะมาอยู่ตรงนี้', listEmptyTitle: 'เพลย์ลิสต์นี้ยังไม่มีเพลง',
  listEmpty: 'ค้นหาเพลง แล้วกด ⋯ → เพิ่มลงเพลย์ลิสต์', findSongs: 'ค้นหาเพลง', browseHome: 'ดูเพลงยอดนิยม',
  fade: 'ค่อยๆ ดัง / ค่อยๆ เบา', fadeNote: 'ต้นเพลงค่อยๆ ดังขึ้น ท้ายเพลงค่อยๆ เบาลง', sec: '{n} วิ',
  sleep: 'ตั้งเวลาปิดเพลง', sleepEnd: 'จบเพลงนี้', min: '{n} นาที', sleepLeft: 'ปิดในอีก {m} นาที', sleepAtEnd: 'ปิดหลังจบเพลงนี้',
  mini: 'หน้าต่างเล็ก', miniNote: 'หน้าต่างเล็กที่อยู่บนสุดเสมอ', miniExit: 'กลับเป็นหน้าต่างใหญ่',
  subsTiming: 'เลื่อนเวลาซับ (วิดีโอนี้)', subsEarlier: 'ซับช้าไป: ให้ขึ้นเร็วขึ้น', subsLater: 'ซับเร็วไป: ให้ขึ้นช้าลง',
  subsAuto: 'อัตโนมัติ', subsAutoNote: 'กลับไปใช้เวลาอัตโนมัติ (เผื่อช่วงเปิดของ MV)', secShort: 'วิ',
  pinPanel: 'ปักหมุดให้เปิดค้าง',
  subsMvMismatch: 'MV นี้ยาวไม่เท่ากับเพลง ซับเลยตั้งเวลาเองไม่ได้',
  subsTapHint: 'กดปุ่มตอนท่อนนี้เริ่มร้อง:', subsTap: 'เริ่มร้องแล้ว', subsResync: 'ตั้งเวลาซับใหม่', subsShift: 'ซับของวิดีโอนี้เลื่อนไปเท่านี้',
  radio: 'วิทยุจากเพลงนี้', radioNote: 'เล่นเพลงนี้ แล้วต่อด้วยเพลงแนวเดียวกัน',
  stats: 'สรุปการฟังเดือนนี้', statsPlays: 'ฟัง {n} ครั้ง', statsTime: 'ฟังไป {h} ชม. {m} นาที', statsTopSongs: 'เพลงที่ฟังบ่อย', statsTopArtists: 'ศิลปินที่ฟังบ่อย',
  statsTimes: '{n} ครั้ง', statsEmpty: 'ฟังเพลงสักหน่อย แล้วสรุปการฟังของเดือนนี้จะมาอยู่ตรงนี้',
  customize: 'ปรับแต่ง', hideCustomize: 'ซ่อนแถบปรับแต่ง', subsNote: 'เนื้อเพลงขึ้นตามจังหวะเพลงในหน้ากำลังเล่น',
  bgNoteAuto: 'ยังไม่ได้เลือกรูป: ตอนนี้ใช้สีจากเพลงที่กำลังเล่น',
  bgNoteOwn: 'ใช้รูปของคุณเป็นพื้นหลัง ลบรูปเพื่อกลับไปใช้สีจากเพลง',
  bgChange: 'เปลี่ยนรูป', bgRemove: 'ลบรูป', cropTitle: 'ครอบรูป',
  cropHint: 'ลากเพื่อเลื่อนรูป ซูมด้วยแถบเลื่อนหรือลูกกลิ้งเมาส์ กรอบมีสัดส่วนเท่ากับหน้าต่างแอป',
  cropZoom: 'ซูม', cropApply: 'ใช้รูปนี้', cropSharp: 'ความคมชัด', cropWorking: 'กำลังทำ…',
  cropSharpNote: 'เพิ่มความคมของขอบภาพ ช่วยให้รูปที่เบลอนิดหน่อยดูชัดขึ้น',
  cropSmall: 'ส่วนที่เลือกมีขนาด {w} × {h} พิกเซล แต่จอกว้าง {s} ภาพจึงจะดูนุ่มกว่าปกติ ลองซูมออกหรือเลือกรูปที่ใหญ่กว่านี้เพื่อให้คมที่สุด', mvFull: 'เต็มจอ', mvExit: 'ออกจากเต็มจอ',
  subs: 'ซับเนื้อเพลง (หน้ากำลังเล่น)', subsOn: 'แสดงเนื้อเพลงเป็นซับ', subsOff: 'ซ่อนซับ',
  mute: 'ปิดเสียง', unmute: 'เปิดเสียง',
  nowStyle: 'รูปแบบหน้ากำลังเล่น', nowStyles: { cards: 'การ์ด', video: 'ดู MV', image: 'รูปพื้นหลัง' },
  more: 'ตัวเลือกเพิ่มเติม', clearLiked: 'ลบเพลงที่ถูกใจทั้งหมด', clearLikedConfirm: 'ลบเพลงทั้ง {n} เพลงออกจากเพลงที่ถูกใจ?',
  on: 'เปิด', off: 'ปิด', autoplay: 'เล่นอัตโนมัติ', autoplayNote: 'พอคิวหมด เล่นเพลงแนวเดียวกันต่อให้เอง', artist: 'ศิลปิน',
  artistLoading: 'กำลังหาเพลงของศิลปินนี้…', artistNone: 'ไม่พบเพลงของศิลปินนี้', openArtist: 'ไปที่หน้าศิลปิน',
  shortcuts: 'ปุ่มลัด',
  keys: [
    ['Space', 'เล่น / หยุด'], ['Ctrl + →', 'เพลงถัดไป'], ['Ctrl + ←', 'เพลงก่อนหน้า'], ['→ / ←', 'เดินหน้า / ถอยหลัง 5 วินาที'],
    ['↑ / ↓', 'เพิ่ม / ลดเสียง'], ['L', 'ถูกใจเพลงนี้'], ['R', 'โหมดเล่นซ้ำ'], ['/', 'ค้นหา'], ['[ / ]', 'ซับ MV ที่ตั้งเวลาเอง: เร็วขึ้น / ช้าลง 0.5 วินาที'], ['?', 'ดูรายการนี้'],
    ['Ctrl + Alt + P / → / ←', 'กดจากแอปไหนก็ได้ (แอป Windows): เล่น/หยุด, เพลงถัดไป, ก่อนหน้า'],
  ],
  chart: 'ยอดนิยมในไทย', chartNote: 'มิวสิกวิดีโอยอดนิยมบน YouTube ในประเทศไทย', audiusTrending: 'มาแรงบน Audius',
  yourPlaylists: 'เพลย์ลิสต์ของคุณ', greeting: ['สวัสดีตอนเช้า', 'สวัสดีตอนบ่าย', 'สวัสดีตอนเย็น'],
  searchPlaceholder: 'อยากฟังเพลงอะไร?', all: 'ทั้งหมด', youtube: 'YouTube', audius: 'Audius',
  sharePlaylist: 'แชร์เพลย์ลิสต์นี้', shareTitle: 'แชร์เพลย์ลิสต์', shareQrHint: 'สแกนด้วยมือถือเพื่อเปิดเพลย์ลิสต์นี้', shareTooLongQr: 'เพลย์ลิสต์นี้ยาวเกินกว่าจะทำเป็น QR code ได้ ให้ส่งลิงก์แทน', copyLink: 'คัดลอกลิงก์', copied: 'คัดลอกแล้ว', sharedTitle: 'มีคนแชร์เพลย์ลิสต์มาให้', importAdd: 'เพิ่มลงในคลังของคุณ', notNow: 'ไว้ก่อน', andMore: 'และอีก {n} เพลง', undo: 'เลิกทำ', deleteTitle: 'ลบเพลย์ลิสต์นี้?', deleteBody: '“{n}” และเพลง {c} เพลงในนั้นจะถูกลบออกจากคลังของคุณ', deleted: 'ลบ “{n}” แล้ว', likedCleared: 'ลบเพลงที่ถูกใจ {n} เพลงแล้ว', removeAll: 'ลบทั้งหมด', merged: 'เพิ่ม {n} เพลงลงใน “{p}” แล้ว', dedupe: 'ลบเพลงซ้ำ', deduped: 'ลบเพลงซ้ำ {n} เพลงแล้ว', importSame: 'คุณมีเพลย์ลิสต์นี้อยู่แล้ว: “{name}”', openExisting: 'เปิดอันที่มีอยู่', importCopy: 'เพิ่มอีกชุด', mergeInto: 'หรือเพิ่มเพลงลงใน…', mergeAdd: 'เพิ่ม {n} เพลง', mergeNone: 'มีครบทุกเพลงแล้ว', linkCopied: 'คัดลอกลิงก์แล้ว: ใครเปิดก็ได้เพลย์ลิสต์นี้', shareSkipped: 'ไฟล์ของคุณเอง {n} เพลงแชร์ไม่ได้',
  recentSearches: 'ค้นหาล่าสุด', clearRecent: 'ล้าง', remove: 'ลบ',
  searchHint: 'กด Enter เพื่อค้นใน YouTube และ Audius', searchQuota: 'การค้น YouTube แต่ละครั้งใช้โควตารายวันที่ทุกคนใช้ร่วมกัน จึงค้นเมื่อกด Enter',
  topResult: 'ผลลัพธ์ยอดนิยม', songs: 'เพลง', noResults: 'ไม่พบ “{q}”', searching: 'กำลังค้นหา…',
  ytError: 'YouTube: {e}', audiusError: 'ตอนนี้เชื่อมต่อ Audius ไม่ได้',
  playNext: 'เล่นถัดไป', addQueue: 'เพิ่มในคิว', addPlaylist: 'เพิ่มลงเพลย์ลิสต์', newPlaylist: 'เพลย์ลิสต์ใหม่', like: 'เพิ่มในเพลงที่ถูกใจ',
  unlike: 'เอาออกจากเพลงที่ถูกใจ', removeFromPlaylist: 'เอาออกจากเพลย์ลิสต์นี้', removeFromQueue: 'เอาออกจากคิว',
  play: 'เล่น', shuffle: 'สุ่ม', pause: 'หยุดชั่วคราว', rename: 'เปลี่ยนชื่อ', delete: 'ลบเพลย์ลิสต์', deleteConfirm: 'ลบ “{n}” ไหม?',
  playlistName: 'ชื่อเพลย์ลิสต์', songsCount: '{n} เพลง', playlist: 'เพลย์ลิสต์', fromSpotify: 'นำเข้าจาก Spotify',
  create: 'สร้างเพลย์ลิสต์', importSpotify: 'นำเข้าเพลย์ลิสต์', addFiles: 'เพิ่มไฟล์เพลง', clear: 'ล้าง', saveQueue: 'บันทึกเป็นเพลย์ลิสต์',
  queueEmpty: 'คิวว่าง เลือกเพลงจากหน้าแรกหรือค้นหาได้เลย', nextUp: 'ถัดไป',
  importTitle: 'นำเข้าเพลย์ลิสต์', importCsv: 'ไฟล์ CSV', importText: 'วางรายชื่อเพลง', importYoutube: 'เพลย์ลิสต์ YouTube',
  importEmpty: 'ไม่พบเพลงในนั้น',
  csvHelp: 'จาก Spotify ด้วยบัญชีฟรี: เปิด exportify.app → ล็อกอินด้วย Spotify → กด Export ข้างเพลย์ลิสต์ที่ต้องการ ไฟล์จาก TuneMyMusic, Soundiiz หรือสเปรดชีตก็ใช้ได้ (มีคอลัมน์ชื่อเพลง และควรมีคอลัมน์ศิลปิน) แต่ละเพลงจะถูกจับคู่กับวิดีโอ YouTube ตอนเล่น',
  csvDrop: 'ลากไฟล์ CSV มาวางตรงนี้ หรือคลิกเพื่อเลือกไฟล์',
  csvToLiked: 'ใส่เพลงลงในเพลงที่ถูกใจ (ไฟล์ชื่อ “liked” จะใส่ให้เอง)',
  textLabel: 'รายชื่อเพลง บรรทัดละเพลง', textHelp: 'เขียน “ศิลปิน - ชื่อเพลง” บรรทัดละเพลง (มีเลขลำดับนำหน้าได้) แต่ละเพลงจะถูกจับคู่กับวิดีโอ YouTube ตอนเล่น',
  ytLabel: 'ลิงก์เพลย์ลิสต์ YouTube หรือ YouTube Music', ytHelp: 'เพลย์ลิสต์สาธารณะหรือแบบไม่เป็นสาธารณะ (ลิงก์มีคำว่า “list=”) เล่นได้ทันทีไม่ต้องจับคู่',
  spotifyTitle: 'นำเข้าเพลย์ลิสต์ Spotify', spotifyLabel: 'ลิงก์เพลย์ลิสต์หรืออัลบั้ม Spotify',
  spotifyHelp: 'ใน Spotify: … → แชร์ → คัดลอกลิงก์ ใช้ได้กับเพลย์ลิสต์ของคุณและของคนอื่นที่เป็นสาธารณะ แต่เพลย์ลิสต์ที่ Spotify ทำเอง (เช่น Today’s Top Hits, Daily Mix) แอปอื่นอ่านไม่ได้ แต่ละเพลงจะถูกจับคู่กับวิดีโอ YouTube ตอนเล่น ต้องมีคีย์แอป Spotify บนเซิร์ฟเวอร์ ซึ่ง Spotify ให้เฉพาะบัญชี Premium',
  importing: 'กำลังนำเข้า…', import: 'นำเข้า', cancel: 'ยกเลิก', spotifyNotSetUp: 'ยังนำเข้าจากลิงก์ Spotify ไม่ได้ เพราะ Spotify ให้คีย์แอปเฉพาะบัญชี Premium ใช้แท็บ “ไฟล์ CSV” แทนได้ (ใช้บัญชีฟรีได้)',
  lyrics: 'เนื้อเพลง', noLyrics: 'ไม่พบเนื้อเพลงของเพลงนี้', lyricsLoading: 'กำลังหาเนื้อเพลง…', lyricsSource: 'เนื้อเพลงจาก LRCLIB',
  close: 'ปิด', nowPlayingView: 'หน้ากำลังเล่น', finding: 'กำลังหาเพลงนี้บน YouTube…', source: 'แหล่ง', duration: 'เวลา', title: 'ชื่อเพลง',
  ytNote: 'เพลงจาก YouTube เล่นผ่านตัวเล่นของ YouTube เอง ซึ่งอาจมีโฆษณาของ YouTube',
  bg: 'พื้นหลัง', bgAuto: 'ตามเพลง', bgPick: 'เลือกรูป', settings: 'ตั้งค่าพื้นหลัง', full: 'เต็มจอ',
  showPanel: 'แสดงคลังของคุณ', hidePanel: 'ซ่อนคลังของคุณ', repeatOne: 'เล่นซ้ำเพลงเดียว', repeatAll: 'เล่นซ้ำทั้งหมด', repeatOff: 'ไม่เล่นซ้ำ',
  nothing: 'ยังไม่มีเพลงที่เล่น', loadingStart: 'กำลังโหลดเพลง…', localFile: 'ไฟล์ในเครื่อง', volume: 'ระดับเสียง',
};
export function useText(): Text {
  const { lang } = useI18n();
  return lang === 'th' ? TH : EN;
}

// ---------- artist links ----------
/** Opens an artist's page; provided by the player view so every song list can link to artists. */
export const OpenArtist = createContext<((name: string) => void) | null>(null);

/** An artist credit ("A feat. B") whose main name links to the artist page. */
export function ArtistName({ artist }: { artist: string }) {
  const openArtist = useContext(OpenArtist);
  const x = useText();
  const main = primaryArtist(artist);
  if (!openArtist || !main || main === '—') return <>{artist}</>;
  const rest = artist.slice(artist.indexOf(main) + main.length);
  return (
    <>
      <span
        className="artist-link"
        role="link"
        tabIndex={0}
        title={x.openArtist}
        onClick={(e) => {
          e.stopPropagation();
          openArtist(main);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.stopPropagation(), openArtist(main))}
      >
        {main}
      </span>
      {rest}
    </>
  );
}

// ---------- small helpers ----------
export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const hue = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};
export const gradient = (t: { title: string; artist: string }) =>
  `linear-gradient(135deg, hsl(${hue(t.title)} 60% 40%), hsl(${hue(t.artist)} 60% 22%))`;

export function Cover({ track, className = '' }: { track: Track | undefined; className?: string }) {
  // Some covers are on servers that are down: fall back to a colour cover instead of a broken image.
  const [broken, setBroken] = useState<string | null>(null);
  if (!track) return <div className={`cover ${className}`} />;
  return track.cover && broken !== track.cover ? (
    <img className={`cover ${className}`} src={track.cover} alt="" decoding="async" loading="lazy" draggable={false} onError={() => setBroken(track.cover)} />
  ) : (
    <div className={`cover fallback ${className}`} style={{ background: gradient(track) }}>
      <Music size={22} />
    </div>
  );
}

/** 2x2 mosaic of the first covers, like Spotify's playlist art. */
export function Mosaic({ tracks, cover, className = '' }: { tracks: Track[]; cover?: string | null; className?: string }) {
  if (cover) return <img className={`cover ${className}`} src={cover} alt="" draggable={false} />;
  const four = tracks.filter((t) => t.cover).slice(0, 4);
  if (four.length < 4) return <Cover track={tracks[0]} className={className} />;
  return (
    <div className={`cover mosaic ${className}`}>
      {four.map((t) => (
        <img key={t.id} src={t.cover!} alt="" draggable={false} />
      ))}
    </div>
  );
}

export function LikedArt({ className = '' }: { className?: string }) {
  return (
    <div className={`cover liked-art ${className}`}>
      <Heart size={22} fill="currentColor" />
    </div>
  );
}

// ---------- the ⋯ menu on every song ----------
export function SongMenu({
  track, player, library, onRemove, removeLabel, children,
}: { track: Track; player: Player; library: Library; onRemove?: () => void; removeLabel?: string; children?: ReactNode }) {
  const x = useText();
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) {
        setOpen(false);
        setSub(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const liked = player.liked.includes(track.id);
  const done = () => {
    setOpen(false);
    setSub(false);
  };
  return (
    <div className="song-menu" ref={ref}>
      <button className="icon-btn" aria-label="More" aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen((o) => !o))}>
        <MoreHorizontal size={17} />
      </button>
      {open && (
        <div className="menu-pop" role="menu" onClick={(e) => e.stopPropagation()}>
          <button role="menuitem" onClick={() => (player.playNext(track), done())}>
            <ListStart size={15} /> {x.playNext}
          </button>
          <button role="menuitem" onClick={() => (player.addToQueue([track]), done())}>
            <ListEnd size={15} /> {x.addQueue}
          </button>
          <button role="menuitem" onClick={() => (void player.startRadio(track), done())} title={x.radioNote}>
            <Radio size={15} /> {x.radio}
          </button>
          <button role="menuitem" onClick={() => setSub((s) => !s)} aria-expanded={sub}>
            <ListPlus size={15} /> {x.addPlaylist}
          </button>
          {sub && (
            <div className="menu-sub">
              <button
                onClick={() => {
                  const name = window.prompt(x.playlistName, `${x.playlist} ${library.playlists.length + 1}`);
                  if (name) library.create(name, [track]);
                  done();
                }}
              >
                <Plus size={14} /> {x.newPlaylist}
              </button>
              {library.playlists.map((p) => {
                const has = p.tracks.some((t) => t.id === track.id);
                return (
                  <button key={p.id} disabled={has} onClick={() => (library.addTracks(p.id, [track]), done())}>
                    {has ? <Check size={14} /> : <span className="menu-dot" />} {p.name}
                  </button>
                );
              })}
            </div>
          )}
          <button role="menuitem" onClick={() => (player.toggleLike(track), done())}>
            <Heart size={15} fill={liked ? 'currentColor' : 'none'} /> {liked ? x.unlike : x.like}
          </button>
          {onRemove && (
            <button role="menuitem" onClick={() => (onRemove(), done())}>
              <Trash2 size={15} /> {removeLabel}
            </button>
          )}
          {children}
        </div>
      )}
    </div>
  );
}

// ---------- a song row (lists, playlists, search, queue) ----------
export interface RowDrag {
  index: number;
  onMove: (from: number, to: number) => void;
}
let dragFrom = -1;

export function SongRow({
  track, n, active, playing, player, library, onPlay, onRemove, removeLabel, drag, showSource = true,
}: {
  track: Track;
  n?: number;
  active?: boolean;
  playing?: boolean;
  player: Player;
  library: Library;
  onPlay: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  drag?: RowDrag;
  showSource?: boolean;
}) {
  const x = useText();
  const [over, setOver] = useState(false);
  const liked = player.liked.includes(track.id);
  const dragProps = drag
    ? {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          dragFrom = drag.index;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(drag.index)); // some engines won't drag without data
        },
        onDragOver: (e: DragEvent) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          if (dragFrom >= 0) drag.onMove(dragFrom, drag.index);
          dragFrom = -1;
        },
      }
    : {};
  return (
    <div className={`song-row ${active ? 'active' : ''} ${over ? 'drop' : ''}`} onDoubleClick={onPlay} {...dragProps}>
      {drag && <GripVertical size={14} className="grip" />}
      {n !== undefined && <span className="song-n">{active && playing ? <span className="eq" /> : n}</span>}
      <button className="song-main" onClick={onPlay}>
        <Cover track={track} className="thumb" />
        <span className="track-text">
          <b>{track.title}</b>
          <small>
            {track.source === 'File' || track.source === 'MP3' ? track.artist : <ArtistName artist={track.artist} />}
            {showSource && <span className={`src src-${track.source.toLowerCase()}`}>{track.source === 'File' || track.source === 'MP3' ? x.localFile : track.source}</span>}
          </small>
        </span>
      </button>
      <button className={`icon-btn like ${liked ? 'on' : ''}`} onClick={() => player.toggleLike(track)} aria-label={liked ? x.unlike : x.like}>
        <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
      </button>
      <span className="song-time">{track.duration ? fmt(track.duration) : ''}</span>
      <SongMenu track={track} player={player} library={library} onRemove={onRemove} removeLabel={removeLabel} />
    </div>
  );
}

/** Big square card (Home rows). */
export function Card({ title, sub, art, onOpen, onPlay }: { title: string; sub?: string; art: ReactNode; onOpen: () => void; onPlay?: () => void }) {
  return (
    <div className="card" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <div className="card-art">
        {art}
        {onPlay && (
          <button className="card-play" aria-label="Play" onClick={(e) => (e.stopPropagation(), onPlay())}>
            <PlayGlyph />
          </button>
        )}
      </div>
      <b>{title}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

export function PlayGlyph({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />
    </svg>
  );
}
