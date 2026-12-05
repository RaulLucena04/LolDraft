import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AramAugment, AramLive, AramLoadout, Champion, CommandError } from "../types";
import { api } from "../api";
import { ChampionAvatar } from "./ChampionAvatar";
import { ItemCard } from "./LoadoutPanel";
import { formatPercent } from "../lib/format";

interface AramScreenProps {
  champions: Champion[];
  hasProfiles: boolean;
  onHome: () => void;
  onInspect: (championKey: number) => void;
}

type Editing = { team: "own" } | { team: "enemy"; index: number };

/** Cada cuánto se relee la partida en curso. */
const SYNC_INTERVAL_MS = 3000;

type Sync =
  | { kind: "live"; mayhem: boolean; gameMode: string; seconds: number }
  | { kind: "idle" }
  | { kind: "other"; gameMode: string }
  | { kind: "error"; message: string }
  | { kind: "off" };

const RARITY_LABEL: Record<AramAugment["rarity"], string> = {
  silver: "Plata",
  gold: "Oro",
  prismatic: "Prismático",
};

const RARITY_TONE: Record<AramAugment["rarity"], string> = {
  silver: "border-line text-ink/80",
  gold: "border-gold/50 text-gold",
  prismatic: "border-teal/50 text-teal",
};

const PROFILE_SOURCE_LABEL = {
  profile: "Perfil estratégico",
  riot_tags: "Solo tags Riot",
  none: "Sin perfil ni tags",
} as const;

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function filled(values: (number | null)[]): number[] {
  return values.filter((key): key is number => key !== null);
}

/** Coloca los rivales leídos en cinco huecos sin inventar campeones. */
function padSlots(keys: number[], size: number): (number | null)[] {
  const next: (number | null)[] = Array.from({ length: size }, () => null);
  keys.slice(0, size).forEach((key, index) => {
    next[index] = key;
  });
  return next;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${String(safe % 60).padStart(2, "0")}`;
}

function errorMessage(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as CommandError).message === "string"
  ) {
    return (error as CommandError).message;
  }
  return String(error);
}

function AugmentIcon({ augment }: { augment: AramAugment }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        aria-hidden="true"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-line/90 bg-surface2 text-xs font-bold text-muted"
      >
        {augment.name.slice(0, 2)}
      </span>
    );
  }
  return (
    <img
      src={`/augments/${augment.icon}.png`}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className="h-11 w-11 shrink-0 rounded-md border border-line/80 bg-bg object-cover"
    />
  );
}

function AugmentRow({ augment, rank }: { augment: AramAugment; rank: number }) {
  const reasons = augment.reasons.filter((reason) => reason.code !== "function");
  return (
    <li className="rounded-lg border border-line/80 bg-bg/40 p-2">
      <div className="flex items-start gap-2">
        <span className="relative shrink-0">
          <AugmentIcon augment={augment} />
          <span className="absolute -left-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded bg-bg/90 px-1 text-[9px] font-bold text-gold">
            {rank}
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <p className="text-[11px] font-semibold leading-tight text-ink">
              {augment.name}
            </p>
            <span className={`chip ${RARITY_TONE[augment.rarity]}`}>
              {RARITY_LABEL[augment.rarity]}
            </span>
            <span
              className="chip tabular border-line/80 text-muted"
              title="Prioridad de encaje 0-100. No es una probabilidad de que el aumento te salga."
            >
              encaje {Math.round(augment.score * 100)}
            </span>
          </div>
          <p className="mt-1 text-[10px] leading-snug text-muted">
            {augment.function}
          </p>
          {reasons.length > 0 && (
            <ul className="mt-1 space-y-0.5">
              {reasons.slice(0, 2).map((reason) => (
                <li
                  key={reason.code}
                  className="text-[10px] leading-snug text-gold/90"
                >
                  <span className="font-semibold">{reason.label}: </span>
                  {reason.detail}
                </li>
              ))}
            </ul>
          )}
          {augment.notes.length > 0 && (
            <p className="mt-1 text-[9px] leading-snug text-muted/80">
              {augment.notes.join(" · ")}
            </p>
          )}
          <div className="mt-1 flex flex-wrap gap-1">
            {augment.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="chip border-line/70 text-[9px] text-muted"
                title="Etiqueta oficial de Riot"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>
    </li>
  );
}

export function AramScreen({
  champions,
  hasProfiles,
  onHome,
  onInspect,
}: AramScreenProps) {
  const [ownPick, setOwnPick] = useState<number | null>(null);
  const [enemies, setEnemies] = useState<(number | null)[]>([
    null,
    null,
    null,
    null,
    null,
  ]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<AramLoadout | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoSync, setAutoSync] = useState(true);
  const [sync, setSync] = useState<Sync>({ kind: "idle" });
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const requestSeq = useRef(0);
  const lastPayload = useRef("");

  const byKey = useMemo(() => {
    const map = new Map<number, Champion>();
    for (const champion of champions) map.set(champion.key, champion);
    return map;
  }, [champions]);

  const usedKeys = useMemo(() => {
    const keys = new Set<number>(filled(enemies));
    if (ownPick !== null) keys.add(ownPick);
    return keys;
  }, [enemies, ownPick]);

  const ownChampion = ownPick === null ? null : (byKey.get(ownPick) ?? null);
  const enemyKeys = useMemo(() => filled(enemies), [enemies]);
  const enemyCount = enemyKeys.length;

  useEffect(() => {
    if (ownPick === null) {
      setResult(null);
      setError(null);
      setLoading(false);
      return;
    }
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      api
        .aramRecommend(ownPick, enemyKeys)
        .then((output) => {
          if (seq === requestSeq.current) setResult(output);
        })
        .catch((caught) => {
          if (seq !== requestSeq.current) return;
          setResult(null);
          setError(errorMessage(caught));
        })
        .finally(() => {
          if (seq === requestSeq.current) setLoading(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [ownPick, enemyKeys]);

  /** Vuelca una lectura de la partida sin inventar huecos ni campeones. */
  const applyLive = useCallback((live: AramLive) => {
    if (live.ownChampion) setOwnPick(live.ownChampion.key);
    setEnemies(padSlots(live.enemyChampions.map((champion) => champion.key), 5));
  }, []);

  /** Una lectura de la Live Client Data API; solo aplica si el estado cambió. */
  const readLive = useCallback(
    async (announce: boolean) => {
      try {
        const live = await api.aramLive();
        if (!live.mayhem) {
          lastPayload.current = "";
          setSync({ kind: "other", gameMode: live.gameMode });
          return;
        }
        const key = JSON.stringify({
          aram: live.aram,
          mode: live.gameMode,
          own: live.ownChampion?.key ?? null,
          enemies: live.enemyChampions.map((champion) => champion.key),
        });
        if (key !== lastPayload.current) {
          lastPayload.current = key;
          applyLive(live);
          if (announce) {
            setNotice(
              live.unknownChampions.length > 0
                ? `Partida leída: tu campeón y ${live.enemyChampions.length} rivales. ${live.unknownChampions.length} nombre(s) del juego no están en el catálogo y se omitieron.`
                : `Partida leída: tu campeón y ${live.enemyChampions.length} rivales. Objetos y aumentos actualizados.`,
            );
          }
        }
        setSync({
          kind: "live",
          mayhem: live.mayhem,
          gameMode: live.gameMode,
          seconds: live.gameTimeSeconds,
        });
      } catch (caught) {
        lastPayload.current = "";
        const code = (caught as CommandError).code;
        if (code === "aram_not_in_game") {
          setSync({ kind: "idle" });
        } else if (code === "aram_live_unreachable") {
          setSync({ kind: "idle" });
        } else {
          setSync({ kind: "error", message: errorMessage(caught) });
        }
      }
    },
    [applyLive],
  );

  // Seguimiento continuo: mientras la pantalla está abierta se relee la
  // partida cada tres segundos. Un fallo nunca borra la composición manual.
  useEffect(() => {
    if (!autoSync) {
      setSync({ kind: "off" });
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      await readLive(false);
      if (!cancelled) timer = window.setTimeout(tick, SYNC_INTERVAL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [autoSync, readLive]);

  const refreshNow = async () => {
    setRefreshing(true);
    try {
      await readLive(true);
    } finally {
      setRefreshing(false);
    }
  };

  const setSlotChampion = (target: Editing, key: number | null) => {
    if (target.team === "own") {
      setOwnPick(key);
      return;
    }
    setEnemies((values) =>
      values.map((value, index) => (index === target.index ? key : value)),
    );
  };

  const available = useMemo(() => {
    const needle = normalize(query.trim());
    return champions.filter((champion) => {
      if (usedKeys.has(champion.key)) return false;
      if (needle.length === 0) return true;
      return normalize(`${champion.name} ${champion.title}`).includes(needle);
    });
  }, [champions, query, usedKeys]);

  const editingLabel =
    editing === null
      ? ""
      : editing.team === "own"
        ? "tu campeón"
        : `rival ${editing.index + 1}`;

  const clearAll = () => {
    setOwnPick(null);
    setEnemies([null, null, null, null, null]);
    setResult(null);
    setError(null);
    setEditing(null);
    setQuery("");
    setNotice(null);
    // Si sigues en partida, la siguiente lectura vuelve a rellenar la composición.
    lastPayload.current = "";
  };

  const renderSlot = (
    team: "enemy",
    index: number,
    label: string,
    key: number | null,
  ) => {
    const champion = key === null ? null : (byKey.get(key) ?? null);
    const active = editing !== null && editing.team === team && editing.index === index;
    return (
      <div
        key={`${team}-${index}`}
        className={`relative rounded-lg border p-1.5 ${
          active ? "border-gold/70 bg-gold/5" : "border-line bg-surface2/40"
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setEditing({ team, index });
            setQuery("");
          }}
          className="block w-full text-left"
          title={label}
        >
          <span className="flex items-center gap-1.5">
            {champion ? (
              <ChampionAvatar champion={champion} size="sm" />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-10 w-10 items-center justify-center rounded-md border border-dashed border-line text-xs text-muted"
              >
                +
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-[11px] font-semibold text-ink">
                {champion?.name ?? "Vacío"}
              </span>
              <span className="block truncate text-[9px] uppercase tracking-wider text-muted">
                {label}
              </span>
            </span>
          </span>
        </button>
        {champion && (
          <button
            type="button"
            onClick={() => setSlotChampion({ team, index }, null)}
            className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded bg-bg/85 text-[9px] font-bold text-muted hover:text-red-200"
            aria-label={`Vaciar ${label}`}
            title="Vaciar"
          >
            ×
          </button>
        )}
      </div>
    );
  };

  const ownSlot = (
    <div
      key="own-pick"
      className="rounded-lg border border-gold/35 bg-gold/5 p-2"
      title="Tu campeón en ARAM: Caos"
    >
      <button
        type="button"
        onClick={() => {
          setEditing({ team: "own" });
          setQuery("");
        }}
        className="flex w-full items-center gap-2 text-left"
      >
        {ownChampion ? (
          <ChampionAvatar champion={ownChampion} size="md" />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-md border border-dashed border-gold/40 text-[10px] font-bold text-gold"
          >
            Tú
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate font-display text-sm font-bold text-ink">
            {ownChampion?.name ?? "Elige tu campeón"}
          </span>
          <span className="block truncate text-[9px] uppercase tracking-wider text-muted">
            {ownChampion ? "Tu pick · ARAM: Caos" : "Haz clic para elegir"}
          </span>
        </span>
      </button>
    </div>
  );

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1400px] flex-col px-6 pb-6 pt-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 pb-4">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onHome} className="btn-ghost px-3 py-1.5 text-xs">
            ← Inicio
          </button>
          <div>
            <p className="eyebrow text-gold">ARAM: Caos</p>
            <h1 className="font-display text-xl font-bold text-ink">
              Objetos y aumentos
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip border-line text-muted" title="En este modo las runas están desactivadas">
            Sin runas
          </span>
          <button
            type="button"
            onClick={() => setAutoSync((value) => !value)}
            aria-pressed={autoSync}
            className={`px-3 py-1.5 text-xs ${autoSync ? "btn-ghost border-success/40 text-success" : "btn-ghost"}`}
            title="Lee tu partida de ARAM cada tres segundos (solo lectura)"
          >
            {autoSync ? "● Siguiendo partida" : "○ Seguimiento pausado"}
          </button>
          <button
            type="button"
            onClick={() => void refreshNow()}
            disabled={refreshing}
            className="btn-ghost px-3 py-1.5 text-xs"
            title="Leer la partida ahora mismo"
          >
            {refreshing ? "Leyendo…" : "Actualizar"}
          </button>
          <button type="button" onClick={clearAll} className="btn-ghost px-3 py-1.5 text-xs">
            Limpiar
          </button>
        </div>
      </header>

      <p
        className={`mt-2 flex items-center gap-1.5 text-[11px] ${
          sync.kind === "live"
            ? "text-success"
            : sync.kind === "other" || sync.kind === "error"
              ? "text-warning"
              : "text-muted"
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${
            sync.kind === "live"
              ? "bg-success"
              : sync.kind === "other" || sync.kind === "error"
                ? "bg-warning"
                : "bg-muted/60"
          }`}
        />
        {sync.kind === "live"
          ? `${sync.mayhem ? "ARAM: Caos" : "ARAM"} detectado · ${formatClock(sync.seconds)} · tu campeón y los rivales se actualizan solos.`
          : sync.kind === "other"
            ? `Partida detectada en modo ${sync.gameMode || "desconocido"}: no es ARAM: Caos. La composición no se toca.`
            : sync.kind === "off"
              ? "Seguimiento pausado: rellena la composición a mano."
              : sync.kind === "error"
                ? sync.message
                : "Buscando una partida de ARAM en curso… Si no estás jugando, elige tu campeón a mano."}
      </p>

      {notice && (
        <p className="mt-2 rounded-md border border-line bg-surface2/60 px-3 py-2 text-[11px] text-muted">
          {notice}
        </p>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Con una partida abierta, ARAM: Caos lee tu campeón y los cinco rivales.
        También puedes elegirlos a mano. La lista de aumentos es una prioridad de
        encaje para tu campeón y su composición, no una promesa de que vayan a
        salir.
      </p>

      <main className="mt-4 grid flex-1 grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="flex flex-col gap-4 xl:col-span-5">
          <section className="panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="eyebrow text-gold">Composición</p>
              <span className="text-[10px] uppercase tracking-wider text-muted">
                {enemyCount}/5 rivales
              </span>
            </div>

            <div className="mt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Tu campeón
              </p>
              <div className="mt-1.5">{ownSlot}</div>
            </div>

            <div className="mt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Rival
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {[0, 1, 2, 3, 4].map((index) =>
                  renderSlot(
                    "enemy",
                    index,
                    `Rival ${index + 1}`,
                    enemies[index] ?? null,
                  ),
                )}
              </div>
            </div>

            {editing && (
              <div className="mt-3 rounded-lg border border-gold/30 bg-bg/40 p-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gold">
                    Elegir campeón para {editingLabel}
                  </p>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="text-[10px] font-semibold text-muted hover:text-ink"
                  >
                    Cerrar
                  </button>
                </div>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar campeón…"
                  className="field mt-2 w-full py-1.5 text-xs"
                  aria-label="Buscar campeón"
                  autoFocus
                />
                <div className="mt-2 max-h-56 overflow-y-auto">
                  {available.length === 0 ? (
                    <p className="px-1 py-3 text-[11px] text-muted">
                      Sin campeones disponibles con esa búsqueda.
                    </p>
                  ) : (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1">
                      {available.map((champion) => (
                        <button
                          key={champion.key}
                          type="button"
                          onClick={() => {
                            setSlotChampion(
                              editing.team === "own"
                                ? { team: "own" }
                                : { team: "enemy", index: editing.index },
                              champion.key,
                            );
                            setEditing(null);
                            setQuery("");
                          }}
                          title={`${champion.name} · ${champion.title}`}
                          className="relative block aspect-square w-full overflow-hidden rounded-md border border-line transition hover:-translate-y-0.5 hover:border-gold/60"
                        >
                          <ChampionAvatar
                            champion={champion}
                            size="fill"
                            className="rounded-none border-0"
                          />
                          <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-bg/95 via-bg/70 to-transparent px-1 pb-0.5 pt-3 text-left text-[9px] font-semibold text-ink">
                            {champion.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="panel p-4">
            <p className="eyebrow text-gold">Cómo se calcula</p>
            <ul className="mt-2 space-y-1.5 text-[10px] leading-relaxed text-muted">
              <li>
                Los objetos se ordenan por encaje funcional con tu campeón y por
                las amenazas confirmadas del rival.
              </li>
              <li>
                El inicio se limita a los objetos de Guardián, los que se compran
                al empezar en ARAM.
              </li>
              <li>
                Los aumentos sin función curada no se puntúan; se conservan en el
                catálogo con su rareza y sus etiquetas oficiales de Riot.
              </li>
            </ul>
            {!hasProfiles && (
              <p className="mt-2 rounded-md border border-warning/35 bg-warning/5 px-2 py-1.5 text-[10px] leading-snug text-warning">
                No hay perfiles estratégicos cargados: el encaje usará solo los
                tags de Riot hasta que importes el piloto desde Inicio.
              </p>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-4 xl:col-span-7">
          {ownPick === null ? (
            <section className="panel p-6 text-center">
              <p className="font-display text-sm font-bold text-ink">
                Elige tu campeón para empezar
              </p>
              <p className="mt-1 text-[11px] text-muted">
                Con tu campeón y los rivales ya puedes ver objetos y aumentos
                adaptados.
              </p>
            </section>
          ) : error ? (
            <section className="panel border-red/30 p-4">
              <p className="text-[11px] text-red-200">{error}</p>
            </section>
          ) : result === null ? (
            <section className="panel p-4">
              <p className="text-[11px] text-muted">
                {loading ? "Calculando objetos y aumentos…" : "Sin datos."}
              </p>
            </section>
          ) : (
            <>
              <section className="panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="eyebrow text-gold">Objetos</p>
                    <p className="mt-0.5 font-display text-sm font-bold text-ink">
                      {result.championName}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="chip border-line text-muted">
                      {PROFILE_SOURCE_LABEL[result.profileSource]}
                    </span>
                    {result.buildSource === "metasrc" && (
                      <span
                        className="chip border-gold/35 text-gold"
                        title="Núcleo y botas de la build de ARAM: Caos publicada por METAsrc."
                      >
                        {result.buildName ?? "Build METAsrc"}
                      </span>
                    )}
                    {result.buildSource === "template" && result.buildName && (
                      <span
                        className="chip border-gold/35 text-gold"
                        title="No hay build específica de ARAM; se usa la plantilla curada del campeón."
                      >
                        {result.buildName}
                      </span>
                    )}
                    {result.buildSource === "rules" && (
                      <span className="chip border-line text-muted">
                        Reglas por función
                      </span>
                    )}
                    {result.profileInferred && (
                      <span className="chip border-warning/40 text-warning">
                        Perfil inferido
                      </span>
                    )}
                    {loading && (
                      <span className="chip border-gold/40 text-gold">
                        Actualizando…
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {result.starter && (
                    <div>
                      <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-muted">
                        Inicio
                      </p>
                      <ItemCard item={result.starter} />
                    </div>
                  )}
                  {result.boots && (
                    <div>
                      <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-muted">
                        Botas
                      </p>
                      <ItemCard item={result.boots} />
                    </div>
                  )}
                </div>

                {result.core.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-muted">
                      Núcleo
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {result.core.map((item) => (
                        <ItemCard key={item.id} item={item} />
                      ))}
                    </div>
                  </div>
                )}

                {result.situational.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-muted">
                      Situacionales
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {result.situational.map((item) => (
                        <ItemCard key={item.id} item={item} dense />
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[9px] uppercase tracking-wider text-muted">
                    Catálogo {result.catalogVersion} · reglas {result.rulesVersion}
                    {result.threats.length > 0
                      ? ` · ${result.enemyPicks} rivales leídos (${formatPercent(result.enemyConfidence, 0)} de datos)`
                      : ""}
                  </p>
                  {result.buildSourceUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        void api
                          .openExternal(result.buildSourceUrl!)
                          .catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-gold/90 underline-offset-2 hover:text-gold hover:underline"
                      title="Abrir la ficha de esta build en METAsrc (fuente externa)"
                    >
                      <span aria-hidden="true">↗</span>
                      Ver build en METAsrc
                    </button>
                  )}
                </div>
              </section>

              <section className="panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="eyebrow text-gold">Aumentos priorizados</p>
                  <span
                    className="text-[10px] uppercase tracking-wider text-muted"
                    title="Aumentos con función curada que se puntúan frente al total del parche."
                  >
                    {result.augmentCurated}/{result.augmentTotal} curados ·{" "}
                    {result.augmentCatalogVersion}
                  </span>
                </div>
                {result.augments.length === 0 ? (
                  <p className="mt-2 text-[11px] text-muted">
                    No hay aumentos con encaje suficiente para este campeón. Prueba
                    a añadir rivales o revisa el perfil del campeón.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {result.augments.map((augment, index) => (
                      <AugmentRow
                        key={augment.id}
                        augment={augment}
                        rank={index + 1}
                      />
                    ))}
                  </ul>
                )}
              </section>

              <section className="panel p-4">
                <p className="eyebrow text-gold">Avisos</p>
                <ul className="mt-2 space-y-1 text-[10px] leading-relaxed text-muted">
                  {result.caveats.map((caveat, index) => (
                    <li key={index} className="flex gap-1.5">
                      <span aria-hidden="true" className="text-gold/70">
                        ·
                      </span>
                      <span>{caveat}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => onInspect(result.champion)}
                  className="mt-2 text-[10px] font-semibold text-gold/90 hover:text-gold"
                >
                  Ver perfil del campeón
                </button>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
