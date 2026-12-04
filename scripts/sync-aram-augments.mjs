#!/usr/bin/env node
// Genera el catálogo de aumentos de ARAM: Caos a partir de CommunityDragon y
// aplica la curación mantenida a mano en `aram-augment-curation.json`.
//
// - Los nombres, la rareza, las etiquetas oficiales y los iconos son datos de
//   Riot servidos por CommunityDragon. No se inventan.
// - `function`, `fit`, `counters` y `notes` son curación propia: describen qué
//   hace el aumento y con qué familia de campeón encaja. Los aumentos sin
//   curación quedan marcados como tales y solo se puntúan por su etiqueta.
//
// Uso:
//   node scripts/sync-aram-augments.mjs
//   node scripts/sync-aram-augments.mjs --patch 16.23
//   node scripts/sync-aram-augments.mjs --no-icons

import { mkdir, writeFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataFile = path.join(
  root,
  "crates",
  "loldraft-engine",
  "data",
  "aram-augments-v1.json",
);
const curationFile = path.join(root, "scripts", "aram-augment-curation.json");
const iconDir = path.join(root, "apps", "desktop", "public", "augments");

const args = process.argv.slice(2);
const noIcons = args.includes("--no-icons");
const patchArg = args.find((arg) => arg.startsWith("--patch="));
const patch = patchArg ? patchArg.slice("--patch=".length) : "16.23";

const RARITY = {
  kSilver: "silver",
  kGold: "gold",
  kPrismatic: "prismatic",
};

const TAG = {
  kDamage: "damage",
  kResilience: "resilience",
  kUtility: "utility",
  kSpeed: "speed",
  kAlly: "ally",
  kEconomy: "economy",
  kQuest: "quest",
  kQuestline: "questline",
  kClassicish: "classicish",
  kGeneral: "general",
};

const RARITY_ORDER = { silver: 0, gold: 1, prismatic: 2 };

// Debe coincidir con `FitTag` del motor. Un tag desconocido rompería la carga
// del catálogo en Rust, así que se falla aquí con un mensaje claro.
const FIT_TAGS = new Set([
  "tank",
  "frontline",
  "bruiser",
  "assassin",
  "burst",
  "mage",
  "marksman",
  "support",
  "enchanter",
  "engage",
  "poke",
  "sustain",
  "auto_attack",
  "ad",
  "ap",
  "mana",
  "crit",
  "on_hit",
  "mobility",
  "durability",
  "early_game",
  "late_game",
  "utility",
  "heal_shield",
  "anti_tank",
  "dps",
  "splitpush",
  "catch",
  "economy",
]);

const THREAT_IDS = new Set([
  "physical",
  "magic",
  "hard_cc",
  "sustain",
  "tanks",
  "burst",
  "poke",
  "engage",
  "catch",
  "mobility",
  "dps",
  "splitpush",
  "siege",
  "early_pressure",
  "scaling",
]);

function iconSlug(rawPath) {
  const leaf = rawPath.split("/").pop() ?? "";
  return leaf
    .replace(/_(small|large)\.png$/i, "")
    .replace(/\.png$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
}

// Los iconos viven en dos carpetas de CommunityDragon (`cherry` y `kiwi`) y
// algunos aumentos solo traen versión `large`. Se prueban todas las rutas
// conocidas antes de rendirse.
function iconCandidates(slug) {
  const folders = ["cherry", "kiwi"];
  const suffixes = ["small", "large"];
  const urls = [];
  for (const folder of folders) {
    urls.push(
      `/plugins/rcp-be-lol-game-data/global/default/assets/ux/${folder}/augments/icons/${slug}.png`,
    );
    for (const suffix of suffixes) {
      urls.push(
        `/plugins/rcp-be-lol-game-data/global/default/assets/ux/${folder}/augments/icons/${slug}_${suffix}.png`,
      );
    }
  }
  return urls;
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} -> HTTP ${response.status}`);
  }
  return response.json();
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const base = `https://raw.communitydragon.org/${patch}`;
  const lists = await fetchJson(
    `${base}/plugins/rcp-be-lol-game-data/global/default/v1/augment-lists.json`,
  );
  const aram = lists.find((entry) => entry.modeName === "KIWI_JADE");
  if (!aram) {
    throw new Error("CommunityDragon no devolvió la lista KIWI_JADE (ARAM: Caos).");
  }
  const augments = await fetchJson(
    `${base}/plugins/rcp-be-lol-game-data/global/es_es/v1/cherry-augments.json`,
  );
  const byKey = new Map(augments.map((augment) => [augment.augmentNameId, augment]));

  let curation = {};
  if (await exists(curationFile)) {
    curation = JSON.parse(await readFileText(curationFile));
  }

  const entries = [];
  const seen = new Set();
  for (const rawPath of aram.augmentList) {
    const id = rawPath.split("/").pop();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const augment = byKey.get(id);
    if (!augment) continue;
    const rarity = RARITY[augment.rarity];
    if (!rarity) continue;
    const tags = (augment.augmentDisplayTags ?? [])
      .map((tag) => TAG[tag])
      .filter(Boolean);
    const own = curation[id] ?? {};
    for (const fit of own.fit ?? []) {
      if (!FIT_TAGS.has(fit.tag)) {
        throw new Error(`aumento ${id}: tag de encaje desconocido «${fit.tag}»`);
      }
    }
    for (const counter of own.counters ?? []) {
      if (!THREAT_IDS.has(counter.threat)) {
        throw new Error(
          `aumento ${id}: amenaza desconocida «${counter.threat}»`,
        );
      }
    }
    entries.push({
      id,
      name: augment.nameTRA,
      rarity,
      tags,
      icon: iconSlug(augment.augmentSmallIconPath ?? id),
      function: own.function ?? null,
      fit: own.fit ?? [],
      counters: own.counters ?? [],
      notes: own.notes ?? [],
    });
  }

  entries.sort(
    (left, right) =>
      RARITY_ORDER[left.rarity] - RARITY_ORDER[right.rarity] ||
      left.name.localeCompare(right.name, "es"),
  );

  const document = {
    schema: "1",
    version: patch,
    source: "CommunityDragon (Riot Games)",
    license: "Datos del juego de Riot Games; curación propia de LolDraft",
    augmentCount: entries.length,
    curatedCount: entries.filter((entry) => entry.function !== null).length,
    augments: entries,
  };

  await mkdir(path.dirname(dataFile), { recursive: true });
  await writeFile(dataFile, `${JSON.stringify(document, null, 2)}\n`, "utf8");

  if (!noIcons) {
    await mkdir(iconDir, { recursive: true });
    let downloaded = 0;
    let skipped = 0;
    for (const entry of entries) {
      const target = path.join(iconDir, `${entry.icon}.png`);
      if (await exists(target)) {
        skipped += 1;
        continue;
      }
      let saved = false;
      for (const candidate of iconCandidates(entry.icon)) {
        const response = await fetch(`${base}${candidate}`);
        if (!response.ok) continue;
        const bytes = Buffer.from(await response.arrayBuffer());
        await writeFile(target, bytes);
        saved = true;
        break;
      }
      if (!saved) {
        console.warn(`icono no encontrado: ${entry.id} (${entry.icon})`);
        continue;
      }
      downloaded += 1;
    }
    console.log(`iconos: ${downloaded} descargados, ${skipped} ya existían`);
  }

  console.log(
    `ARAM: Caos ${patch}: ${entries.length} aumentos (${document.curatedCount} curados)`,
  );
}

async function readFileText(file) {
  const { readFile } = await import("node:fs/promises");
  return readFile(file, "utf8");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
