import { useRef } from "react";
import type { ChangeEvent } from "react";
import type { Bootstrap, Side } from "../types";
import { formatRelative } from "../lib/format";
import { Logo } from "./Logo";
import { SideBadge, StatusPill } from "./Badges";
import { StatsDatasetsCard } from "./StatsDatasetsCard";
import type { Toast } from "./ToastStack";
import { UpdatesCard } from "./UpdatesCard";

interface HomeProps {
  bootstrap: Bootstrap;
  busy: boolean;
  syncing: boolean;
  importingProfiles: boolean;
  importingSet: boolean;
  autoImporting: boolean;
  onNewDraft: (side: Side) => void;
  onSoloq: () => void;
  onAram: () => void;
  onOpenSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onSync: () => void;
  onImportPilot: () => void;
  onImportSet: (file: File) => void;
  onNotify: (kind: Toast["kind"], message: string) => void;
}

export function Home({
  bootstrap,
  busy,
  syncing,
  importingProfiles,
  importingSet,
  autoImporting,
  onNewDraft,
  onSoloq,
  onAram,
  onOpenSession,
  onDeleteSession,
  onSync,
  onImportPilot,
  onImportSet,
  onNotify,
}: HomeProps) {
  const { data, sessions } = bootstrap;
  const setFileInput = useRef<HTMLInputElement>(null);
  const coverage =
    data.championCount > 0
      ? Math.round((data.championsWithRoles / data.championCount) * 100)
      : 0;
  const loadingData = autoImporting || importingProfiles;
  const dataReady = data.profileCount > 0;
  const toolsDisabled = busy || syncing || loadingData || importingSet;

  const handleSetFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onImportSet(file);
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1400px] flex-col px-6 pb-6 pt-5">
      <header className="flex items-center justify-between gap-4 border-b border-line/70 pb-5">
        <Logo />
        <div className="flex items-center gap-2">
          {data.patch ? (
            <StatusPill tone="info">Parche {data.patch}</StatusPill>
          ) : (
            <StatusPill tone="warn">Parche sin fijar</StatusPill>
          )}
          <StatusPill tone={data.warnings.length ? "warn" : "ok"}>
            {data.warnings.length ? "Datos con avisos" : "Datos locales listos"}
          </StatusPill>
        </div>
      </header>

      <main className="grid flex-1 grid-cols-1 gap-5 py-5 xl:grid-cols-12">
        <section className="flex flex-col gap-5 xl:col-span-8">
          <div className="panel relative overflow-hidden p-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold/70 to-transparent"
            />
            <p className="eyebrow">Simulador · Análisis · SoloQ</p>
            <div className="rule mt-3" aria-hidden="true">
              <span className="text-[9px] leading-none">◆</span>
            </div>
            <h1 className="mt-5 max-w-2xl text-[2.5rem] font-bold leading-[1.12] text-ink">
              Simula el draft.
              <br />
              <span className="text-gold/75">Entiende la composición.</span>
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">
              Elige tu lado y juega el draft completo: picks, baneos, objetos y
              runas, con el motivo de cada recomendación. Si estás en partida,
              SoloQ lee el champ select y te dice qué elegir en tu turno.
            </p>

            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onNewDraft("blue")}
                className="group relative overflow-hidden border border-blue/40 bg-blueSoft/40 px-5 py-4 pl-6 text-left transition hover:border-blue hover:bg-blueSoft/60 disabled:opacity-50"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-0.5 bg-blue"
                />
                <span className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-[0.08em] text-blue-100">
                  Empezar como Azul
                </span>
                <span className="mt-1 block text-xs text-muted">
                  Primer turno del draft
                </span>
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-lg text-blue/70 transition group-hover:translate-x-0.5">
                  →
                </span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onNewDraft("red")}
                className="group relative overflow-hidden border border-red/40 bg-redSoft/40 px-5 py-4 pl-6 text-left transition hover:border-red hover:bg-redSoft/60 disabled:opacity-50"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-0.5 bg-red"
                />
                <span className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-[0.08em] text-red-100">
                  Empezar como Rojo
                </span>
                <span className="mt-1 block text-xs text-muted">
                  Segundo turno del draft
                </span>
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-lg text-red/70 transition group-hover:translate-x-0.5">
                  →
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={onSoloq}
              className="group relative mt-4 flex w-full items-center gap-3 border border-gold/40 bg-gold/[0.06] px-4 py-3 pl-6 text-left transition hover:border-gold hover:bg-gold/10"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-0.5 bg-gold"
              />
              <span className="relative flex-1">
                <span className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-[0.08em] text-ink">
                  Draft de SoloQ
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted">
                  Se conecta solo al cliente durante el champ select y te da el
                  mejor pick, objetos y runas para tu turno.
                </span>
              </span>
              <span className="text-lg text-gold/70 transition group-hover:translate-x-0.5">
                →
              </span>
            </button>

            <button
              type="button"
              onClick={onAram}
              className="group relative mt-3 flex w-full items-center gap-3 border border-teal/40 bg-teal/[0.06] px-4 py-3 pl-6 text-left transition hover:border-teal hover:bg-teal/10"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-0.5 bg-teal"
              />
              <span className="relative flex-1">
                <span className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-[0.08em] text-ink">
                  ARAM: Caos
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted">
                  Detecta tu partida y rellena tu campeón y los cinco rivales:
                  objetos adaptados y aumentos priorizados. Sin runas.
                </span>
              </span>
              <span className="text-lg text-teal/70 transition group-hover:translate-x-0.5">
                →
              </span>
            </button>

            <p className="mt-4 text-[11px] leading-relaxed text-muted/80">
              Cada recomendación explica por qué. Lo que no se sabe se marca
              como pendiente: nunca se rellena con datos inventados.
            </p>
          </div>

          <div className="panel p-5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ink">Drafts recientes</h2>
                <p className="mt-1 text-xs text-muted">
                  Se guardan automáticamente tras cada acción.
                </p>
              </div>
              <span className="chip tabular">{sessions.length} guardados</span>
            </div>

            {sessions.length === 0 ? (
              <div className="mt-5 rounded-lg border border-dashed border-line px-4 py-8 text-center">
                <p className="text-sm font-semibold text-ink">
                  Todavía no hay drafts
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">
                  Empieza uno con Azul o Rojo. Podrás deshacer, rehacer y
                  recuperarlo al cerrar la aplicación.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-line/70">
                {sessions.map((session) => {
                  const progress =
                    session.totalActions > 0
                      ? (session.actionCount / session.totalActions) * 100
                      : 0;
                  return (
                    <li
                      key={session.id}
                      className="flex items-center gap-3 py-3 first:pt-1 last:pb-1"
                    >
                      <div
                        aria-hidden="true"
                        className={`h-8 w-1 rounded-full ${
                          session.side === "blue" ? "bg-blue" : "bg-red"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <SideBadge side={session.side} />
                          <span className="tabular text-xs text-muted">
                            {session.actionCount} / {session.totalActions} acciones
                          </span>
                          <span className="text-[11px] text-muted/70">
                            {formatRelative(session.updatedAt)}
                          </span>
                        </div>
                        <div className="bar mt-2">
                          <span
                            className={
                              session.side === "blue" ? "bg-blue" : "bg-red"
                            }
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenSession(session.id)}
                        disabled={busy}
                        className="btn-ghost px-3 py-1.5 text-xs"
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSession(session.id)}
                        disabled={busy}
                        className="rounded-md px-2 py-1 text-xs text-muted transition hover:bg-redSoft/50 hover:text-red-200 disabled:opacity-40"
                        aria-label="Eliminar draft"
                        title="Eliminar draft"
                      >
                        ×
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-5 xl:col-span-4">
          <div className="panel p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Datos del juego</p>
                <h2 className="mt-2 font-display text-lg font-bold text-ink">
                  {dataReady ? "Todo listo" : "Preparando datos"}
                </h2>
              </div>
              <StatusPill
                tone={loadingData ? "info" : dataReady ? "ok" : "warn"}
              >
                {loadingData ? "Cargando" : dataReady ? "Listo" : "Pendiente"}
              </StatusPill>
            </div>

            <div className="mt-4 flex items-end gap-2">
              <span className="font-display text-4xl font-bold leading-none tabular text-gold">
                {data.championCount}
              </span>
              <span className="pb-1 text-xs text-muted">
                campeones disponibles
              </span>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>Roles conocidos</span>
                <span className="tabular">
                  {data.championsWithRoles} / {data.championCount}
                </span>
              </div>
              <div className="bar mt-1.5">
                <span className="bg-success" style={{ width: `${coverage}%` }} />
              </div>
            </div>

            {data.profileCount > 0 && (
              <div className="mt-3">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Análisis de composición</span>
                  <span className="tabular">
                    {data.profileCount} / {data.championCount}
                  </span>
                </div>
                <div className="bar mt-1.5">
                  <span
                    className="bg-gold"
                    style={{
                      width: `${
                        data.championCount > 0
                          ? Math.round(
                              (data.profileCount / data.championCount) * 100,
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <p className="mt-1.5 text-[10px] leading-relaxed text-muted/70">
                  Los campeones sin perfil se muestran como pendientes; nunca se
                  rellenan con datos inventados.
                </p>
              </div>
            )}

            {dataReady ? (
              <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
                <span className="mt-0.5 text-success" aria-hidden="true">
                  ✓
                </span>
                <span>
                  Ya puedes simular drafts y pedir recomendaciones. No hace falta
                  importar nada.
                </span>
              </p>
            ) : (
              <>
                <p className="mt-4 text-xs leading-relaxed text-muted">
                  {loadingData
                    ? "Estamos cargando los datos de análisis que vienen con la app…"
                    : "Faltan los datos de análisis. Vienen incluidos en la app: se cargan con un clic."}
                </p>
                <button
                  type="button"
                  onClick={onImportPilot}
                  disabled={toolsDisabled}
                  className="btn-gold mt-3 w-full text-xs"
                >
                  {loadingData ? "Cargando datos…" : "Importar datos"}
                </button>
              </>
            )}

            <p className="mt-3 text-[10px] leading-relaxed text-muted/70">
              Todo se guarda en tu equipo. La app no envía tu draft a ningún
              servidor.
            </p>

            <details className="group mt-4 border-t border-line/70 pt-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-wider text-muted transition hover:text-ink [&::-webkit-details-marker]:hidden">
                Opciones avanzadas
                <span
                  aria-hidden="true"
                  className="text-gold transition-transform group-open:rotate-90"
                >
                  ›
                </span>
              </summary>

              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={onSync}
                  disabled={toolsDisabled}
                  className="btn-ghost w-full text-xs"
                >
                  {syncing ? "Actualizando campeones…" : "Actualizar campeones"}
                </button>
                <button
                  type="button"
                  onClick={onImportPilot}
                  disabled={toolsDisabled}
                  className="btn-ghost w-full text-xs"
                >
                  {loadingData
                    ? "Cargando datos…"
                    : "Recargar datos de análisis"}
                </button>
                <input
                  ref={setFileInput}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={handleSetFile}
                />
                <button
                  type="button"
                  onClick={() => setFileInput.current?.click()}
                  disabled={toolsDisabled}
                  className="btn-ghost w-full text-xs"
                >
                  {importingSet
                    ? "Importando…"
                    : "Importar conjunto revisado (JSON)"}
                </button>

                <p className="text-[10px] leading-relaxed text-muted/70">
                  «Actualizar campeones» descarga nombres y retratos del parche
                  más reciente y conserva los roles ya cargados. El conjunto
                  revisado sustituye los datos de prueba por los de una revisión
                  experta.
                </p>

                <dl className="space-y-1.5 border-t border-line/60 pt-3 text-[11px]">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted">Identidad</dt>
                    <dd className="text-right text-ink">
                      {data.identitySource}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted">Roles</dt>
                    <dd className="text-right text-ink">{data.rolesSource}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted">Perfiles</dt>
                    <dd className="text-right text-ink">
                      {data.profileCount > 0
                        ? `${data.profileCount} · ${
                            data.activeProfileSet ?? "sin versión"
                          }`
                        : "ninguno"}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted">Última actualización</dt>
                    <dd className="text-right text-ink">
                      {data.lastSyncMs
                        ? formatRelative(data.lastSyncMs)
                        : "Semilla empaquetada"}
                    </dd>
                  </div>
                </dl>

                {data.warnings.length > 0 && (
                  <ul className="space-y-1.5 rounded-md border border-warning/20 bg-warning/5 px-3 py-2.5">
                    {data.warnings.map((warning) => (
                      <li
                        key={warning}
                        className="flex gap-2 text-[10px] leading-relaxed text-warning/90"
                      >
                        <span aria-hidden="true">•</span>
                        <span>{warning}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          </div>

          <UpdatesCard currentVersion={bootstrap.appVersion} />

          <details className="panel group p-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-wider text-muted transition hover:text-ink [&::-webkit-details-marker]:hidden">
              Estadísticas observadas (opcional)
              <span
                aria-hidden="true"
                className="text-gold transition-transform group-open:rotate-90"
              >
                ›
              </span>
            </summary>
            <p className="mt-2 text-[10px] leading-relaxed text-muted/70">
              Para usuarios avanzados: importa un CSV o JSON con winrates
              observados. Sin estos datos la app recomienda igual, usando el
              perfil estratégico.
            </p>
            <div className="mt-4 border-t border-line/70 pt-4">
              <StatsDatasetsCard
                defaultPatch={data.patch}
                onNotify={onNotify}
                embedded
              />
            </div>
          </details>
        </aside>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-4 text-[10px] text-muted/70">
        <p>
          LolDraft v{bootstrap.appVersion} · Rust + Tauri · Datos de Riot Data
          Dragon y Meraki Analytics
        </p>
        <p>No afiliado a Riot Games. League of Legends es propiedad de Riot Games.</p>
      </footer>
    </div>
  );
}
