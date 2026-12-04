// Copies package.json's version into src-tauri/Cargo.toml before a release build, so the
// .exe's file version (shown in Windows' installed apps list) matches the app's version.
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const cargoUrl = new URL('../src-tauri/Cargo.toml', import.meta.url);
const cargo = readFileSync(cargoUrl, 'utf8');
// Only the first `version = "…"` line: the [package] one (dependency versions sit inline).
const next = cargo.replace(/^version = "[^"]*"/m, `version = "${version}"`);
if (next !== cargo) {
  writeFileSync(cargoUrl, next);
  console.log(`src-tauri/Cargo.toml version -> ${version}`);
}
