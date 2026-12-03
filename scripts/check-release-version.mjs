// Comprueba que una etiqueta de release coincide con TODOS los manifiestos.
// Uso: node scripts/check-release-version.mjs [vX.Y.Z | X.Y.Z]
//
// Sin argumento usa la versión de package.json y verifica que el resto de
// ficheros estén sincronizados. Con argumento (una etiqueta como v0.1.15)
// además exige que coincida con la versión declarada en el código.

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = process.cwd();

async function readJson(relative) {
  return JSON.parse(await readFile(resolve(ROOT, relative), "utf8"));
}

async function readText(relative) {
  return readFile(resolve(ROOT, relative), "utf8");
}

function normalize(value) {
  return String(value ?? "").trim().replace(/^v/i, "");
}

function cargoWorkspaceVersion(text) {
  const match = /\[workspace\.package\][^[]*?\nversion\s*=\s*"([^"]+)"/.exec(text);
  return match?.[1] ?? null;
}

const problems = [];
const rootPackage = await readJson("package.json");
const expected = normalize(process.argv[2] ?? rootPackage.version);

if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(expected)) {
  console.error(`Versión no válida: "${process.argv[2] ?? rootPackage.version}"`);
  process.exit(1);
}

function expect(label, actual) {
  if (normalize(actual) !== expected) {
    problems.push(`${label}: ${actual ?? "ausente"} (se esperaba ${expected})`);
  }
}

expect("package.json", rootPackage.version);
expect("apps/desktop/package.json", (await readJson("apps/desktop/package.json")).version);
expect("src-tauri/tauri.conf.json", (await readJson("src-tauri/tauri.conf.json")).version);
expect(
  "Cargo.toml [workspace.package]",
  cargoWorkspaceVersion(await readText("Cargo.toml")),
);

const lock = await readJson("package-lock.json");
expect("package-lock.json", lock.version);
if (lock.packages?.[""]) expect('package-lock.json packages[""]', lock.packages[""].version);
if (lock.packages?.["apps/desktop"]) {
  expect('package-lock.json packages["apps/desktop"]', lock.packages["apps/desktop"].version);
}

if (problems.length > 0) {
  console.error("La versión de la release no está sincronizada:");
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error("\nCorrige los manifiestos antes de publicar.");
  process.exit(1);
}

console.log(`Versión ${expected} coherente en todos los manifiestos.`);
