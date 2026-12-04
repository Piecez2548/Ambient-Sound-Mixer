// After `tauri build`: collect the release files into release/ for a GitHub release tagged v<version>.
//
//   Ambient-Sound-Mixer-Setup-<v>.exe   the installer
//   latest.json                         read by this app's updater (tauri-plugin-updater)
//   latest.yml                          read by the old Electron app's updater (electron-updater),
//                                       so Electron installs move to this app on their own
//
// Then: gh release create v<v> release/* --title "v<v>" --notes "..."   (marked Latest)
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO = 'Piecez2548/Ambient-Sound-Mixer';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const bundleDir = join('src-tauri', 'target', 'release', 'bundle', 'nsis');
const built = join(bundleDir, `Ambient Sound Mixer_${version}_x64-setup.exe`);
if (!existsSync(built) || !existsSync(`${built}.sig`)) {
  console.error(`Missing ${built}(.sig). Run "npm run tauri:build" with TAURI_SIGNING_PRIVATE_KEY set.`);
  process.exit(1);
}

const out = 'release';
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) rmSync(join(out, f), { recursive: true, force: true });

const name = `Ambient-Sound-Mixer-Setup-${version}.exe`;
const exe = join(out, name);
copyFileSync(built, exe);
const bytes = readFileSync(exe);
const url = `https://github.com/${REPO}/releases/download/v${version}/${name}`;
const now = new Date().toISOString();

// Tauri updater manifest (signature from the minisign key).
writeFileSync(
  join(out, 'latest.json'),
  JSON.stringify(
    {
      version,
      notes: `Ambient Sound Mixer ${version}`,
      pub_date: now,
      platforms: { 'windows-x86_64': { signature: readFileSync(`${built}.sig`, 'utf8').trim(), url } },
    },
    null,
    2,
  ) + '\n',
);

// electron-updater manifest: same installer. It runs it with "--updated /S --force-run"; the
// installer's pre-install hook removes the Electron app and the post-install hook reopens the app.
const sha512 = createHash('sha512').update(bytes).digest('base64');
writeFileSync(
  join(out, 'latest.yml'),
  [
    `version: ${version}`,
    'files:',
    `  - url: ${name}`,
    `    sha512: ${sha512}`,
    `    size: ${statSync(exe).size}`,
    `path: ${name}`,
    `sha512: ${sha512}`,
    `releaseDate: '${now}'`,
    '',
  ].join('\n'),
);

console.log(`release/ ready for v${version}:`);
for (const f of readdirSync(out)) console.log(`  ${f}`);
