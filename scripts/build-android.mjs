// Build the signed Android APK, then copy it into release/ (see release-android.mjs).
//
// Gradle's client and daemon talk over a Unix-domain socket made in the temp folder. When that
// folder's path has a space in it (a Windows user name like "Windows 11"), the handshake fails
// with "Could not connect to the Gradle daemon" (its 8.3 short name, C:\Users\WINDOW~1\…, fails
// too). So the build gets a plain temp folder of its own: GRADLE_TMP if set, else <drive>:\gtmp.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, parse } from 'node:path';

const env = { ...process.env };
const tmp = env.GRADLE_TMP || join(parse(process.cwd()).root, 'gtmp');
if (/[\s~]/.test(tmp)) {
  console.error(`Temp folder "${tmp}" has a space in it; set GRADLE_TMP to a folder without spaces.`);
  process.exit(1);
}
mkdirSync(tmp, { recursive: true });
env.JAVA_TOOL_OPTIONS = [env.JAVA_TOOL_OPTIONS, `-Djdk.net.unixdomain.tmpdir=${tmp}`, `-Djava.io.tmpdir=${tmp}`].filter(Boolean).join(' ');

const run = (cmd) => {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
// A daemon started earlier without these settings can't be reached; stop it first.
spawnSync(process.platform === 'win32' ? 'gradlew.bat --stop' : './gradlew --stop', {
  cwd: join('src-tauri', 'gen', 'android'),
  stdio: 'ignore',
  shell: true,
  env,
});
run('npx tauri android build --apk');
run('node scripts/release-android.mjs');
