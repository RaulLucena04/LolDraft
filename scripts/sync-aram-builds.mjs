#!/usr/bin/env node
// Genera el catálogo de builds de ARAM: Caos a partir de METAsrc.
//
// - La fuente es la build de ARAM: Caos publicada por METAsrc para cada
//   campeón: núcleo, botas y opciones situacionales. No se inventan objetos:
//   solo se traducen sus identificadores de Riot al catálogo de LolDraft.
// - El catálogo de objetos manda: cualquier objeto que no exista en
//   `items-v1.json` se descarta y se informa por consola.
// - El resultado queda citado con la URL de cada campeón y la fecha de
//   consulta. La app muestra la fuente junto a la build.
//
// Uso:
//   node scripts/sync-aram-builds.mjs
//   node scripts/sync-aram-builds.mjs --champions=nilah,jinx,ahri
//   node scripts/sync-aram-builds.mjs --limit=20
//
// METAsrc bloquea las peticiones directas; se usa su versión de lectura
// pública. Si una página vuelve incompleta se reintenta sin caché.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const championsFile = path.join(
  root,
  "crates",
  "loldraft-data",
  "seeds",
  "champions.json",
);
const itemsFile = path.join(
  root,
  "crates",
  "loldraft-engine",
  "data",
  "items-v1.json",
);
const outputFile = path.join(
  root,
  "crates",
  "loldraft-engine",
  "data",
  "aram-builds-v1.json",
);
const cacheDir = path.join(root, "scripts", ".cache", "metasrc-mayhem");

const args = process.argv.slice(2);
const selected = args
  .find((arg) => arg.startsWith("--champions="))
  ?.slice("--champions=".length)
  .split(",")
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.slice("--limit=".length)) : Infinity;
const concurrencyArg = args.find((arg) => arg.startsWith("--concurrency="));
const concurrency = Math.max(
  1,
  Number(concurrencyArg?.slice("--concurrency=".length) ?? 4),
);
const refresh = args.includes("--refresh");

const READER = "https://r.jina.ai/";
const BASE = "https://www.metasrc.com/es/lol/mayhem/champions";
const REQUEST_HEADERS = {
  "X-No-Cache": "true",
  "X-Timeout": "35",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Convierte el nombre visible al slug que usa METAsrc. Los apóstrofos y los
// puntos desaparecen (`Kai'Sa` -> `kaisa`, `Dr. Mundo` -> `dr-mundo`).
function metasrcSlug(name) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/&/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function alternateSlugs(name) {
  if (name === "Nunu & Willump") return ["nunu-willump", "nunu"];
  // METAsrc acorta algunos nombres y no usa el número romano.
  if (name === "Jarvan IV") return ["jarvan"];
  return [];
}

function itemIds(section) {
  return [...section.matchAll(/static\/items\/[a-z0-9-]+-(\d+)\.png/gi)].map(
    (match) => Number(match[1]),
  );
}

function sectionBetween(text, startPattern, endPattern) {
  const start = text.search(startPattern);
  if (start < 0) return "";
  const rest = text.slice(start);
  const end = rest.slice(1).search(endPattern);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

function cacheFile(slug) {
  return path.join(cacheDir, `${slug}.md`);
}

function validPage(text) {
  return /## .* Artículos/.test(text) && /static\/items\//.test(text);
}

async function readCache(slug) {
  if (refresh) return null;
  try {
    const text = await readFile(cacheFile(slug), "utf8");
    return validPage(text) ? text : null;
  } catch {
    return null;
  }
}

async function writeCache(slug, text) {
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cacheFile(slug), text, "utf8");
}

async function fetchPage(slug) {
  const cached = await readCache(slug);
  if (cached) return cached;
  const target = `${BASE}/${slug}/build`;
  let last = "";
  // La lectura en caché del proxy responde en ~9 s; forzar una petición fresca
  // tarda ~30 s y suele acabar en la página de Cloudflare. Se intenta primero
  // la ruta rápida varias veces y solo se pide fresca como último recurso.
  const attempts = [{}, {}, {}, {}, REQUEST_HEADERS, REQUEST_HEADERS];
  for (let attempt = 0; attempt < attempts.length; attempt += 1) {
    const response = await fetch(`${READER}${target}`, {
      headers: attempts[attempt],
    });
    const text = await response.text();
    last = text;
    if (response.ok && validPage(text)) {
      await writeCache(slug, text);
      return text;
    }
    await sleep(600 + attempt * 400);
  }
  return last;
}

function parseBuild(text, seed, catalogByIcon) {
  const coreSection = sectionBetween(
    text,
    /## .* Artículos/,
    /## Orden de creación de objetos/,
  );
  const rawCore = [...new Set(itemIds(coreSection))];

  const core = [];
  const boots = [];
  const unmapped = [];
  for (const icon of rawCore) {
    const entry = catalogByIcon.get(icon);
    if (!entry) {
      // Los elixires y objetos fuera del catálogo se ignoran, pero se anotan.
      if (![2138, 2139, 2140, 2141].includes(icon)) unmapped.push(icon);
      continue;
    }
    if (entry.slot === "boots") {
      if (!boots.includes(entry.id)) boots.push(entry.id);
    } else if (entry.slot === "item" && !core.includes(entry.id)) {
      core.push(entry.id);
    }
  }

  const bootsSection = sectionBetween(text, /## Botas /, /## /);
  for (const icon of [...new Set(itemIds(bootsSection))]) {
    const entry = catalogByIcon.get(icon);
    if (entry?.slot === "boots" && !boots.includes(entry.id)) {
      boots.push(entry.id);
    }
  }

  const situational = [];
  for (const slot of [4, 5, 6]) {
    const section = sectionBetween(
      text,
      new RegExp(`## Opci[oó]n(?:es)? de objetos de la ranura ${slot}`),
      /## /,
    );
    for (const icon of [...new Set(itemIds(section))]) {
      const entry = catalogByIcon.get(icon);
      if (
        entry?.slot === "item" &&
        !core.includes(entry.id) &&
        !situational.includes(entry.id)
      ) {
        situational.push(entry.id);
      }
    }
  }

  if (core.length === 0) return null;

  return {
    champion: seed.riot_key,
    name: seed.name,
    source: `${BASE}/${seed.metasrcSlug}/build`,
    boots: boots.slice(0, 3),
    core: core.slice(0, 5),
    situational: situational.slice(0, 10),
    unmapped,
  };
}

function patchFrom(text) {
  return (
    text.match(/Build (\d+\.\d+)/)?.[1] ??
    text.match(/Parche\s*(\d+\.\d+)/)?.[1] ??
    null
  );
}

async function readExistingBuilds() {
  try {
    const document = JSON.parse(await readFile(outputFile, "utf8"));
    return Array.isArray(document.builds) ? document.builds : [];
  } catch {
    return [];
  }
}

async function main() {
  const seed = JSON.parse(await readFile(championsFile, "utf8"));
  const catalog = JSON.parse(await readFile(itemsFile, "utf8"));
  const existing = await readExistingBuilds();
  const catalogByIcon = new Map(
    catalog.items.map((entry) => [entry.icon, entry]),
  );

  let champions = seed.champions.map((champion) => ({
    ...champion,
    metasrcSlug: metasrcSlug(champion.name),
  }));

  if (selected) {
    champions = champions.filter(
      (champion) =>
        selected.includes(champion.metasrcSlug) ||
        selected.includes(champion.name.toLowerCase()) ||
        selected.includes(champion.slug.toLowerCase()),
    );
  }
  if (Number.isFinite(limit)) champions = champions.slice(0, limit);

  const builds = [];
  let failures = [];
  const patchCounts = new Map();

  async function tryChampion(champion, index, total, delayMs) {
    const slugs = [champion.metasrcSlug, ...alternateSlugs(champion.name)];
    let parsed = null;
    let text = "";
    let usedSlug = slugs[0];
    for (const slug of slugs) {
      text = await fetchPage(slug);
      const build = parseBuild(
        text,
        { ...champion, metasrcSlug: slug },
        catalogByIcon,
      );
      if (build) {
        parsed = build;
        usedSlug = slug;
        break;
      }
    }

    if (!parsed) {
      console.warn(`sin build: ${champion.name} (${champion.metasrcSlug})`);
      await sleep(delayMs);
      return false;
    }
    if (parsed.unmapped.length > 0) {
      console.warn(
        `${champion.name}: objetos fuera del catálogo ${parsed.unmapped.join(", ")}`,
      );
    }
    if (parsed.core.length === 0 || parsed.boots.length === 0) {
      console.warn(
        `${champion.name}: build incompleta (${parsed.core.length} núcleo, ${parsed.boots.length} botas)`,
      );
      await sleep(delayMs);
      return false;
    }

    const patch = patchFrom(text);
    if (patch) patchCounts.set(patch, (patchCounts.get(patch) ?? 0) + 1);
    const entry = {
      champion: parsed.champion,
      name: parsed.name,
      source: parsed.source,
      boots: parsed.boots,
      core: parsed.core,
      situational: parsed.situational,
    };
    builds.push(entry);
    console.log(
      `${index}/${total} ${champion.name} [${usedSlug}] -> ${entry.core.join(", ")}`,
    );
    await sleep(delayMs);
    return true;
  }

  async function runPass(list, delayMs, workerCount) {
    let next = 0;
    let done = 0;
    const failed = [];
    async function worker() {
      for (;;) {
        const index = next;
        next += 1;
        if (index >= list.length) return;
        const champion = list[index];
        const ok = await tryChampion(
          champion,
          index + 1,
          list.length,
          delayMs,
        );
        done += 1;
        if (!ok) failed.push(champion);
        if (done % 10 === 0 || done === list.length) {
          console.log(`progreso: ${done}/${list.length}`);
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(workerCount, list.length) }, () => worker()),
    );
    return failed;
  }

  failures = await runPass(champions, 500, concurrency);
  // Las respuestas parciales de METAsrc son transitorias: segunda pasada
  // más lenta para no perder campeones por un fallo puntual.
  if (failures.length > 0) {
    console.log(`Reintentando ${failures.length} campeones sin datos...`);
    failures = await runPass(failures, 1500, Math.min(2, concurrency));
  }
  const failureNames = failures.map((champion) => champion.name);

  const version =
    [...patchCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
    catalog.version;

  // El catálogo es incremental: una pasada parcial (`--champions`, `--limit`)
  // o un fallo puntual no borra las builds ya guardadas del resto del roster.
  const seedKeys = new Set(seed.champions.map((champion) => champion.riot_key));
  const merged = new Map();
  for (const build of existing) {
    if (seedKeys.has(build.champion)) merged.set(build.champion, build);
  }
  for (const build of builds) merged.set(build.champion, build);
  const catalogBuilds = [...merged.values()].sort(
    (left, right) => left.champion - right.champion,
  );

  const document = {
    schema: "1",
    version,
    source: "METAsrc (metasrc.com) — ARAM: Caos",
    sourceUrl: `${BASE}`,
    fetchedAt: new Date().toISOString().slice(0, 10),
    buildCount: catalogBuilds.length,
    builds: catalogBuilds,
  };

  await mkdir(path.dirname(outputFile), { recursive: true });
  await writeFile(outputFile, `${JSON.stringify(document, null, 2)}\n`, "utf8");

  console.log(
    `ARAM: Caos ${version}: ${catalogBuilds.length}/${seedKeys.size} builds en el catálogo (${failures.length} sin datos en esta pasada)`,
  );
  if (failureNames.length > 0) {
    console.log(`Sin datos: ${failureNames.join(", ")}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
