import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { primaryArtist } from '../../lib/music';
import { Check, EyeOff, GripVertical, Heart, ListEnd, ListPlus, ListStart, MoreHorizontal, Music, Plus, Radio, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { Player, Track } from '../../state/usePlayer';
import type { Library } from '../../state/useLibrary';
import { usePrompts } from './prompts';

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
  subsTranslate: 'Translate', subsTranslating: 'Translating…', subsTranslateNote: 'Show each line translated into the app’s language (sends the lyrics to Google Translate)',
  subsOther: 'Other lyrics version', subsOtherNote: 'Lyrics sites often have several timings of a song: try the next one', subsNoOther: 'No other version',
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
  // Made for you, Blend, recap, not interested
  notInterested: 'Not interested', hiddenDone: 'You won’t get “{t}” in suggestions again', hiddenSongs: 'Not interested ({n})', hiddenNote: 'Songs you hid aren’t suggested in radio, Autoplay or mixes', hiddenClear: 'Suggest them again', hiddenCleared: 'Hidden songs can be suggested again',
  madeForYou: 'Made for you', madeNote: 'From what you play, like and skip · new every day', dailyMix: 'Daily Mix {n}', mixDiscover: 'New from your artists', mixRepeat: 'On repeat', mixRediscover: 'Liked, not heard lately', andMoreArtists: '{a} and more', mixesBuilding: 'Making your mixes…',
  blend: 'Blend', blendNote: 'Your taste and a friend’s in one playlist', blendInvite: 'Make a Blend', blendYourName: 'Your name (your friend sees it)', blendMakeLink: 'Make the link', blendLinkTitle: 'Send this to a friend', blendLinkNote: 'Whoever opens it gets a playlist of both your tastes', blendNotEnough: 'Play or like a few more songs first, so there’s something of yours to blend.', blendWith: 'Blend with {name}', aFriend: 'a friend', blendMatch: '{p}% taste match', blendShared: 'You both listen to', blendNoShared: 'No artists in common yet: a good way to find new music.', blendSave: 'Save as a playlist', blendSendBack: 'Send yours back', blendName: 'Blend · {a} + {b}', you: 'You', blendOnlyTheirs: 'You haven’t played much here yet, so this is mostly their songs.', blendSaved: 'Saved “{n}”',
  recap: 'Your recap', recapOpen: 'Full recap', recapThisMonth: 'This month', recapYear: 'All of {y}', recapMinutes: 'minutes listened', recapPlays: 'plays', recapDays: 'days listening', recapArtistsN: 'artists', recapTopSong: 'Your top song', recapPeak: 'You listen most {h}', recapHours: ['late at night', 'in the morning', 'in the afternoon', 'in the evening'], recapShare: 'Share image', recapSaved: 'Image saved', recapPlayTop: 'Play top songs', recapSaveTop: 'Save as a playlist', recapTopName: 'Top songs · {p}', recapEmpty: 'Nothing to recap for this period yet.', recapSince: 'Past months are kept from version 0.9.23 on.', recapTimes: '{n} plays',
  healthCheck: 'Check for songs that can’t play', healthTitle: 'Songs that can’t play', healthChecking: 'Checking videos… {d} of {n}', healthFinding: 'Finding other videos of {n} songs…', healthAllGood: 'All {n} songs can play.', healthFound: '{n} songs can’t play any more (removed, private, or not allowed in other apps).', healthNew: 'Another video found', healthNone: 'No other video found', healthRemoveMissing: 'Also remove songs with no other video', healthFix: 'Fix {n} songs', healthFixed: 'Fixed {n} songs', healthLater: 'Songs not matched to a video yet are checked when they play.', healthError: 'Couldn’t check: {e}',
  crossfade: 'Crossfade', crossfadeNote: 'The end of a song blends into the next (YouTube songs)', crossfadeOff: 'Off', crossfadeSec: '{n} s',
  folders: 'Music on this computer', folderAdd: 'Add a music folder', folderNote: 'Songs in these folders show up here, rescanned each time the app opens.', folderRescan: 'Rescan', folderRemove: 'Stop using this folder', folderSongs: '{n} songs', folderScanning: 'Scanning…', folderEmpty: 'No music files in this folder', folderAll: 'All songs on this computer', folderFailed: 'Couldn’t read this folder: {e}',
  remote: 'Phone remote', remoteNote: 'Scan with your phone to play, pause, skip, change the volume and pick the next song from the couch.', remoteWaiting: 'Waiting for a phone…', remoteConnected: 'A phone is connected', remoteStop: 'Stop the remote', remoteOff: 'The remote is off. Open it again on the computer to get a new code.', remoteOffline: 'Can’t reach the computer right now. Retrying…', remoteNotSetUp: 'The remote needs cloud storage, which isn’t set up on this server.', remotePrivacy: 'Private: the code stays between this computer and your phone, and the server only sees scrambled data. Closes by itself after 30 minutes without a phone.', remoteNothing: 'Nothing is playing', remoteUpNext: 'Up next', remoteTitle: 'Ambient Sound Mixer remote', remotePrev: 'Previous', remoteNext: 'Next', remoteSeek: 'Position in the song',
  recapTypes: { loyal: ['The loyal fan', '{a} is {p}% of what you play'], explorer: ['The explorer', '{n} different artists'], repeat: ['On repeat', 'You played “{t}” {n} times'], mixed: ['All-rounder', 'A bit of everything'] } as Record<'loyal' | 'explorer' | 'repeat' | 'mixed', [string, string]>,
};
export type Text = typeof EN;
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
  subsTranslate: 'แปลซับ', subsTranslating: 'กำลังแปล…', subsTranslateNote: 'แสดงคำแปลใต้แต่ละบรรทัดเป็นภาษาของแอป (ส่งเนื้อเพลงไปแปลที่ Google Translate)',
  subsOther: 'เนื้อเพลงเวอร์ชันอื่น', subsOtherNote: 'เว็บเนื้อเพลงมักมีหลายเวอร์ชันที่จับเวลาไม่เหมือนกัน: ลองเวอร์ชันถัดไป', subsNoOther: 'ไม่มีเวอร์ชันอื่น',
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
  notInterested: 'ไม่สนใจเพลงนี้', hiddenDone: 'จะไม่แนะนำ “{t}” อีก', hiddenSongs: 'เพลงที่ไม่สนใจ ({n})', hiddenNote: 'เพลงที่ซ่อนไว้จะไม่ถูกแนะนำในวิทยุ การเล่นอัตโนมัติ และมิกซ์', hiddenClear: 'ให้แนะนำได้อีก', hiddenCleared: 'เพลงที่ซ่อนไว้กลับมาแนะนำได้แล้ว',
  madeForYou: 'ทำมาเพื่อคุณ', madeNote: 'จากเพลงที่คุณฟัง ถูกใจ และกดข้าม · เปลี่ยนใหม่ทุกวัน', dailyMix: 'Daily Mix {n}', mixDiscover: 'เพลงใหม่จากศิลปินที่คุณชอบ', mixRepeat: 'เพลงที่วนฟัง', mixRediscover: 'เพลงโปรดที่ห่างหายไป', andMoreArtists: '{a} และอื่นๆ', mixesBuilding: 'กำลังทำมิกซ์ให้คุณ…',
  blend: 'Blend', blendNote: 'รวมรสนิยมเพลงของคุณกับเพื่อนไว้ในเพลย์ลิสต์เดียว', blendInvite: 'สร้าง Blend', blendYourName: 'ชื่อของคุณ (เพื่อนจะเห็น)', blendMakeLink: 'สร้างลิงก์', blendLinkTitle: 'ส่งลิงก์นี้ให้เพื่อน', blendLinkNote: 'เพื่อนเปิดลิงก์แล้วจะได้เพลย์ลิสต์ที่รวมรสนิยมของทั้งสองคน', blendNotEnough: 'ฟังหรือกดถูกใจเพลงเพิ่มอีกนิดก่อน จะได้มีเพลงของคุณไปผสม', blendWith: 'Blend กับ {name}', aFriend: 'เพื่อน', blendMatch: 'รสนิยมตรงกัน {p}%', blendShared: 'ศิลปินที่ฟังเหมือนกัน', blendNoShared: 'ยังไม่มีศิลปินที่ฟังเหมือนกัน เป็นโอกาสดีที่จะเจอเพลงใหม่', blendSave: 'บันทึกเป็นเพลย์ลิสต์', blendSendBack: 'ส่งของคุณกลับไป', blendName: 'Blend · {a} + {b}', you: 'คุณ', blendOnlyTheirs: 'คุณยังฟังเพลงในแอปไม่มาก Blend นี้จึงเป็นเพลงของเพื่อนเป็นส่วนใหญ่', blendSaved: 'บันทึก “{n}” แล้ว',
  recap: 'สรุปการฟัง', recapOpen: 'ดูสรุปเต็ม', recapThisMonth: 'เดือนนี้', recapYear: 'ทั้งปี {y}', recapMinutes: 'นาทีที่ฟัง', recapPlays: 'ครั้งที่เล่น', recapDays: 'วันที่ฟัง', recapArtistsN: 'ศิลปิน', recapTopSong: 'เพลงอันดับ 1 ของคุณ', recapPeak: 'ฟังมากที่สุดช่วง{h}', recapHours: ['ดึก', 'เช้า', 'บ่าย', 'เย็นถึงค่ำ'], recapShare: 'แชร์ภาพสรุป', recapSaved: 'บันทึกรูปแล้ว', recapPlayTop: 'เล่นเพลงท็อป', recapSaveTop: 'บันทึกเป็นเพลย์ลิสต์', recapTopName: 'เพลงท็อป · {p}', recapEmpty: 'ช่วงนี้ยังไม่มีข้อมูลการฟัง', recapSince: 'สรุปของเดือนที่ผ่านมาเริ่มเก็บตั้งแต่เวอร์ชัน 0.9.23', recapTimes: '{n} ครั้ง',
  healthCheck: 'ตรวจเพลงที่เล่นไม่ได้', healthTitle: 'เพลงที่เล่นไม่ได้', healthChecking: 'กำลังตรวจวิดีโอ… {d} จาก {n}', healthFinding: 'กำลังหาวิดีโออื่นของ {n} เพลง…', healthAllGood: 'ทั้ง {n} เพลงเล่นได้ปกติ', healthFound: '{n} เพลงเล่นไม่ได้แล้ว (วิดีโอถูกลบ ตั้งเป็นส่วนตัว หรือไม่อนุญาตให้เล่นในแอปอื่น)', healthNew: 'เจอวิดีโออื่นแล้ว', healthNone: 'ไม่เจอวิดีโออื่น', healthRemoveMissing: 'เอาเพลงที่ไม่เจอวิดีโออื่นออกด้วย', healthFix: 'แก้ {n} เพลง', healthFixed: 'แก้แล้ว {n} เพลง', healthLater: 'เพลงที่ยังไม่ได้จับคู่กับวิดีโอ จะตรวจตอนเล่น', healthError: 'ตรวจไม่ได้: {e}',
  crossfade: 'ค่อยๆ ข้ามเพลง (Crossfade)', crossfadeNote: 'ท้ายเพลงจะค่อยๆ กลืนเข้าเพลงถัดไป (เพลงจาก YouTube)', crossfadeOff: 'ปิด', crossfadeSec: '{n} วิ',
  folders: 'เพลงในเครื่องนี้', folderAdd: 'เพิ่มโฟลเดอร์เพลง', folderNote: 'เพลงในโฟลเดอร์เหล่านี้จะแสดงที่นี่ และสแกนใหม่ทุกครั้งที่เปิดแอป', folderRescan: 'สแกนใหม่', folderRemove: 'เลิกใช้โฟลเดอร์นี้', folderSongs: '{n} เพลง', folderScanning: 'กำลังสแกน…', folderEmpty: 'ไม่มีไฟล์เพลงในโฟลเดอร์นี้', folderAll: 'เพลงทั้งหมดในเครื่องนี้', folderFailed: 'อ่านโฟลเดอร์นี้ไม่ได้: {e}',
  remote: 'รีโมตมือถือ', remoteNote: 'สแกนด้วยมือถือ แล้วสั่งเล่น หยุด ข้ามเพลง ปรับเสียง และเลือกเพลงถัดไปได้จากที่ไหนก็ได้ในห้อง', remoteWaiting: 'รอมือถือเชื่อมต่อ…', remoteConnected: 'มือถือเชื่อมต่อแล้ว', remoteStop: 'ปิดรีโมต', remoteOff: 'รีโมตปิดแล้ว เปิดใหม่ที่คอมพิวเตอร์เพื่อรับรหัสใหม่', remoteOffline: 'ติดต่อคอมพิวเตอร์ไม่ได้ตอนนี้ กำลังลองใหม่…', remoteNotSetUp: 'รีโมตต้องใช้พื้นที่เก็บข้อมูลบนคลาวด์ ซึ่งเซิร์ฟเวอร์นี้ยังไม่ได้ตั้งค่า', remotePrivacy: 'เป็นส่วนตัว: รหัสอยู่แค่ในคอมพิวเตอร์กับมือถือของคุณ เซิร์ฟเวอร์เห็นแค่ข้อมูลที่เข้ารหัสไว้ ปิดเองเมื่อไม่มีมือถือเชื่อมต่อ 30 นาที', remoteNothing: 'ยังไม่มีเพลงที่เล่น', remoteUpNext: 'ถัดไป', remoteTitle: 'รีโมต Ambient Sound Mixer', remotePrev: 'เพลงก่อนหน้า', remoteNext: 'เพลงถัดไป', remoteSeek: 'ตำแหน่งในเพลง',
  recapTypes: { loyal: ['แฟนพันธุ์แท้', '{a} คิดเป็น {p}% ของเพลงที่คุณฟัง'], explorer: ['นักสำรวจ', 'ฟังศิลปินถึง {n} คน'], repeat: ['ฟังวนไม่เบื่อ', 'เปิด “{t}” ไป {n} ครั้ง'], mixed: ['ฟังได้ทุกแนว', 'ฟังหลากหลายแบบพอดีๆ'] } as Record<'loyal' | 'explorer' | 'repeat' | 'mixed', [string, string]>,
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
  const prompts = usePrompts();
  const hide = () => {
    const before = player.hidden;
    player.hideSong(track);
    prompts.undoable(x.hiddenDone.replace('{t}', track.title), () => player.restoreHidden(before));
  };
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
          <button role="menuitem" onClick={() => (hide(), done())} title={x.hiddenNote}>
            <EyeOff size={15} /> {x.notInterested}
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
