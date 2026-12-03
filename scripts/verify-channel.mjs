// Verifica el canal de actualizaciones local antes de publicarlo.
// Uso: node scripts/verify-channel.mjs [carpeta]
//
// Sin carpeta usa %APPDATA%\<identifier>\updates (el destino de `npm run
// release`). Comprueba que latest.json existe, que su versión y hash son
// válidos, y que el instalador referenciado existe y coincide con el SHA-256.

import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";

const ROOT = process.cwd();

async function readJson(relativeOrAbsolute) {
  return JSON.parse(await readFile(resolve(ROOT, relativeOrAbsolute), "utf8"));
}

function fail(message) {
  console.error(`Canal inválido: ${message}`);
  process.exit(1);
}

async function defaultChannelDir() {
  const tauri = await readJson("src-tauri/tauri.conf.json");
  if (!tauri.identifier) fail("src-tauri/tauri.conf.json no tiene identifier");
  const appData =
    process.platform === "win32"
      ? process.env.APPDATA ?? join(homedir(), "AppData", "Roaming")
      : join(homedir(), ".local", "share");
  return join(appData, tauri.identifier, "updates");
}

const target = process.argv[2] ? resolve(process.argv[2]) : await defaultChannelDir();
const manifestPath = join(target, "latest.json");

let manifest;
try {
  manifest = await readJson(manifestPath);
} catch {
  fail(`no encontré ${manifestPath}`);
}

if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(manifest.version ?? "")) {
  fail(`versión no válida en latest.json: ${manifest.version}`);
}
if (!/^[0-9a-f]{64}$/i.test(manifest.sha256 ?? "")) {
  fail("latest.json no tiene un sha256 hexadecimal de 64 caracteres");
}
if (typeof manifest.installer !== "string" || basename(manifest.installer) !== manifest.installer) {
  fail("el instalador debe ser un nombre de fichero sin rutas");
}

const installerPath = join(target, manifest.installer);
let info;
try {
  info = await stat(installerPath);
} catch {
  fail(`no encontré el instalador ${installerPath}`);
}
if (!info.isFile() || info.size === 0) fail("el instalador está vacío o no es un fichero");

const hash = createHash("sha256").update(await readFile(installerPath)).digest("hex");
if (hash.toLowerCase() !== manifest.sha256.toLowerCase()) {
  fail(`el sha256 no coincide con ${manifest.installer}`);
}

console.log(`Canal ${manifest.version} correcto.`);
console.log(`  instalador ${manifest.installer} (${info.size} B)`);
console.log(`  sha256     ${hash}`);
