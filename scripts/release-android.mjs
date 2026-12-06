// After `tauri android build --apk`: copy the signed APK into release/ as
// Ambient-Sound-Mixer-<v>.apk, next to the Windows installer (run after `npm run release`,
// which empties release/).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const dir = join('src-tauri', 'gen', 'android', 'app', 'build', 'outputs', 'apk', 'universal', 'release');
const apk = existsSync(dir) && readdirSync(dir).find((f) => f.endsWith('.apk') && !f.includes('unsigned'));
if (!apk) {
  console.error(`No signed APK in ${dir}. Run "npx tauri android build --apk" (needs src-tauri/gen/android/keystore.properties).`);
  process.exit(1);
}
mkdirSync('release', { recursive: true });
const to = join('release', `Ambient-Sound-Mixer-${version}.apk`);
copyFileSync(join(dir, apk), to);
console.log(`${to} (${(statSync(to).size / 1048576).toFixed(1)} MB)`);
