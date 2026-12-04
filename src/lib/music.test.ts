import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  lookupTrack, parsePlaylistCsv, parseSongList, primaryArtist, resolveLookup, searchText, similarTracks, songKey, splitTitle,
} from './music';
import type { Track } from '../state/usePlayer';

describe('splitTitle: YouTube titles as song + artist', () => {
  // Real titles from YouTube's Thai music chart, with their channel.
  const cases: [string, string, string, string][] = [
    ['PUN - HPNY', 'PUN', 'HPNY', 'PUN'],
    ['TEMPLE-BOY X STS73 - ຢາກເວົ້າສູ່ຟັງ (อยากเว้าสู่ฟัง) | OFFICIAL MV', 'TEMPLE-BOY', 'ຢາກເວົ້າສູ່ຟັງ (อยากเว้าสู่ฟัง)', 'TEMPLE-BOY X STS73'],
    ['เขาแค่..บ่เปิดโต - ลำเพลิน วงศกร feat. ธีร์ ทีเร็กซ์【SYNC VERSION】', 'ลำเพลิน วงศกร OFFICIAL', 'เขาแค่..บ่เปิดโต', 'ลำเพลิน วงศกร feat. ธีร์ ทีเร็กซ์'],
    ['BENZKHAOKHWAN - ไปต่อไหวไปต่อไหม (GO ON) Feat.HYE | LIVE SESSION', 'QWIN LABEL', 'ไปต่อไหวไปต่อไหม (GO ON) Feat.HYE', 'BENZKHAOKHWAN'],
    ['fellow fellow - เพลงรักที่เธอไม่ฟัง feat. Kakagoesbackhome | Official MV', 'fellowfellowband', 'เพลงรักที่เธอไม่ฟัง feat. Kakagoesbackhome', 'fellow fellow'],
    ['โคตรหนาว -  ดิด คิตตี้ | OFFICIAL MV', 'ดิด คิตตี้ official', 'โคตรหนาว', 'ดิด คิตตี้'],
    ['Mirrr - โจทย์รัก (Original by เล้าโลม) [Duck Rewinds Vol. 2 : Analog Archive]', 'Whattheduck', 'โจทย์รัก', 'Mirrr'],
    ['รักครึ่งนึง อดทนครึ่งนึง - bodyslam「Official MV」', 'Genierock', 'รักครึ่งนึง อดทนครึ่งนึง', 'bodyslam'],
    ['LISA - Christmas Came Early (Visualizer)', 'LISAOfficialVEVO', 'Christmas Came Early', 'LISA'],
    ['คืนคำ', 'guncharlie - Topic', 'คืนคำ', 'guncharlie'],
    ['RachYO - เหมาะสมกันดี (OFFICIAL MV) PROD.CISUMEE', 'RachYO', 'เหมาะสมกันดี', 'RachYO'],
    ['เจ้าชายปีกทอง - ตั๊กแตน ชลดา [MUSIC VIDEO]', 'Takkatan Chollada (ตั๊กแตน ชลดา) OFFICIAL', 'เจ้าชายปีกทอง', 'ตั๊กแตน ชลดา'],
    ["DICEBLUE 'รอ SIS (TER)' (Studio Recording Version)", 'DICE', 'รอ SIS (TER)', 'DICEBLUE'],
    ['ไม่ได้เลวขนาดนั้น x ยิ้มอันตราย - Only Monday [Mashup Version] | Original by PORZAX', 'Only Monday Official', 'ไม่ได้เลวขนาดนั้น x ยิ้มอันตราย', 'Only Monday'],
    // International titles
    ['Ed Sheeran - Shape of You (Official Music Video)', 'Ed Sheeran', 'Shape of You', 'Ed Sheeran'],
    ['The Weeknd - Blinding Lights (Official Audio)', 'TheWeekndVEVO', 'Blinding Lights', 'The Weeknd'],
    ['Coldplay | Yellow', 'Coldplay', 'Yellow', 'Coldplay'],
    ['Bruno Mars - Die With A Smile [Lyrics]', '7clouds', 'Die With A Smile', 'Bruno Mars'],
    ['ความรัก - Bodyslam (FULL 720p)', 'x', 'ความรัก', 'Bodyslam'],
  ];
  it.each(cases)('%s', (raw, channel, title, artist) => {
    expect(splitTitle(raw, channel)).toEqual({ title, artist });
  });
});

describe('parsePlaylistCsv', () => {
  it('reads an Exportify file: quoted fields, escaped commas, several artists, covers, lengths', () => {
    const csv = [
      '"Track URI","Track Name","Artist URI(s)","Artist Name(s)","Album Name","Album Image URL","Track Duration (ms)"',
      '"spotify:track:1","1 ในล้าน","spotify:artist:a,spotify:artist:b","SURIYA MQT,LIL X","1 ในล้าน","https://i.scdn.co/image/abc","199000"',
      '"spotify:track:2","Say ""Hi"",\nthen leave","spotify:artist:c","Earth\\, Wind & Fire","Test","","215000"',
    ].join('\n');
    expect(parsePlaylistCsv(csv)).toEqual([
      { title: '1 ในล้าน', artist: 'SURIYA MQT, LIL X', cover: 'https://i.scdn.co/image/abc', duration: 199 },
      { title: 'Say "Hi", then leave', artist: 'Earth, Wind & Fire', cover: null, duration: 215 },
    ]);
  });
  it('reads a spreadsheet export with ; and a m:ss length', () => {
    const csv = '﻿Title;Artist;Duration\r\nYellow;Coldplay;4:29\r\n;;\r\nFix You;Coldplay;\r\n';
    expect(parsePlaylistCsv(csv)).toEqual([
      { title: 'Yellow', artist: 'Coldplay', cover: null, duration: 269 },
      { title: 'Fix You', artist: 'Coldplay', cover: null, duration: 0 },
    ]);
  });
  it('gives nothing without a title column', () => {
    expect(parsePlaylistCsv('a,b\n1,2')).toEqual([]);
    expect(parsePlaylistCsv('')).toEqual([]);
  });
});

describe('searchText: what YouTube is searched for, for an imported song', () => {
  // Names from a real Exportify export.
  it.each([
    ['ฟ้า - From "ดุจอัปสร"', 'KONGTHAP PEAK', 'KONGTHAP PEAK ฟ้า'],
    ['เหมือนวิวาห์ (Rain wedding) [From "วิมานหนาม"]', 'Jeff Satur', 'Jeff Satur เหมือนวิวาห์ (Rain wedding)'],
    ['คนเดียวในจักรวาล - From "Last Meal Universe อาหารมื้อสุดท้าย"', 'Gun Napat', 'Gun Napat คนเดียวในจักรวาล'],
    ['ย้ายป่า (feat. หงา คาราวาน, เบย์ Southern Boys, ไววิทย์)', 'คณะขวัญใจ, หงา คาราวาน, ไววิทย์, เบย์ Southern Boys', 'คณะขวัญใจ หงา คาราวาน ย้ายป่า'],
    ['Wonderwall - Remastered 2014', 'Oasis', 'Oasis Wonderwall'],
    ['คำที่เกินจะกล่าว (Unplug version)', 'วสันต์17, แมว จิรศักดิ์', 'วสันต์17 แมว จิรศักดิ์ คำที่เกินจะกล่าว (Unplug version)'],
    ['Animal I Have Become', 'Three Days Grace', 'Three Days Grace Animal I Have Become'],
  ])('%s', (title, artist, want) => {
    expect(searchText(title, artist)).toBe(want);
  });
  it('can put the title first (the retry when nothing is found)', () => {
    expect(searchText('นายหญิง', 'PHUMIN', true)).toBe('นายหญิง PHUMIN');
  });
});

describe('resolveLookup', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('retries with the title first when the first search finds nothing, and picks the right length', async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const q = new URL(url).searchParams.get('q')!;
        asked.push(q);
        const items = q.startsWith('PHUMIN')
          ? []
          : [
              { id: 'live', title: 'นายหญิง - PHUMIN [Live]', channel: 'x', thumbnail: '', duration: 307 },
              { id: 'mv', title: 'นายหญิง - Phumin [OFFICIAL MV]', channel: 'Phumin', thumbnail: '', duration: 413 },
            ];
        return new Response(JSON.stringify({ items }), { status: 200 });
      }),
    );
    const t = lookupTrack({ title: 'นายหญิง', artist: 'PHUMIN', cover: null, duration: 414 }, 0, 'l', 'Import');
    const found = await resolveLookup(t);
    expect(asked).toEqual(['PHUMIN นายหญิง', 'นายหญิง PHUMIN']);
    expect(found?.videoId).toBe('mv');
  });
});

describe('parseSongList', () => {
  it('reads "Artist - Song", "Song by Artist", numbering and bare titles', () => {
    expect(parseSongList('1. Bodyslam - ความรัก\n2) Yellow by Coldplay\n\n- HPNY\n')).toEqual([
      { artist: 'Bodyslam', title: 'ความรัก', cover: null, duration: 0 },
      { title: 'Yellow', artist: 'Coldplay', cover: null, duration: 0 },
      { title: 'HPNY', artist: '', cover: null, duration: 0 },
    ]);
  });
});

describe('artist names', () => {
  it('primaryArtist splits at feat. and x, but keeps & and commas in a name', () => {
    expect(primaryArtist('ลำเพลิน วงศกร feat. ธีร์ ทีเร็กซ์')).toBe('ลำเพลิน วงศกร');
    expect(primaryArtist('TEMPLE-BOY X STS73')).toBe('TEMPLE-BOY');
    expect(primaryArtist('Earth, Wind & Fire')).toBe('Earth, Wind & Fire');
  });
  it('songKey ignores case and punctuation', () => {
    expect(songKey('September!')).toBe(songKey('september'));
  });
});

describe('similarTracks (Autoplay)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const song = (id: string, title: string, channel: string, duration = 200) => ({ id, title, channel, thumbnail: '', duration });
  const last: Track = { id: 'yt:now', title: 'Fantasy', artist: 'Earth, Wind & Fire', cover: null, url: '', videoId: 'now', source: 'YouTube' };

  it('mixes the artist with the chart and skips repeats, long mixes and compilations', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const p = new URL(url).searchParams;
        const items = p.get('chart')
          ? [song('c1', 'A - Chart One', 'A'), song('c2', 'รวมเพลงฮิต TikTok ฟังยาวๆ', 'Mix'), song('c3', 'B - Chart Two', 'B'), song('c4', 'C - Long', 'C', 3600)]
          : [
              song('now', 'Earth, Wind & Fire - Fantasy', 'Earth, Wind & Fire'),
              song('e1', 'Earth, Wind & Fire - September', 'Earth, Wind & Fire'),
              song('e2', 'Earth, Wind & Fire - September (Lyrics)', '7clouds'),
              song('e3', 'Earth, Wind & Fire - Let\'s Groove', 'Earth, Wind & Fire'),
            ];
        return new Response(JSON.stringify({ items }), { status: 200 });
      }),
    );
    const out = await similarTracks(last, new Set(['yt:now', `title:${songKey('Fantasy')}`]));
    const titles = out.map((t) => t.title);
    expect(titles).toContain('September');
    expect(titles).toContain("Let's Groove");
    expect(titles).toContain('Chart One');
    expect(titles).toContain('Chart Two');
    expect(titles).not.toContain('Fantasy'); // just played
    expect(titles.filter((t) => t === 'September')).toHaveLength(1); // one of each song
    expect(titles.some((t) => t.includes('รวมเพลง'))).toBe(false); // compilation
    expect(titles).not.toContain('Long'); // an hour long
  });
});
