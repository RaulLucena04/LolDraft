# 06 — Interfaz de usuario

> Estado: diseño. Implementación de la pantalla de simulación en Fase 1; análisis y recomendaciones
> se añaden en Fases 2 y 3.

## 1. Principios visuales

- **Temática League of Legends, pero sobria:** la paleta sale de la interfaz del cliente — azul casi
  negro, crema para el texto, latón dorado para ornamentos y turquesa/rojo para los bandos. Nada de
  neones gratuitos, manchas de color degradadas ni animaciones que distraigan.
- **Geometría angular:** casi nada redondeado. Paneles rectos con cantonaduras de latón, etiquetas y
  retratos con la esquina cortada, barras planas y segmentadas. La única forma redondeada del
  sistema es el orbe de runa, que el cliente dibuja circular.
- **Jerarquía antes que densidad:** el estado del draft y el siguiente turno deben leerse en menos
  de un segundo. El detalle vive en paneles expandibles.
- **Números honestos:** las barras muestran intervalos cuando falta información; no se pinta una
  barra precisa si el dato es desconocido.
- **Una sola fuente de verdad:** la UI representa lo que devuelve Rust. No recalcula reglas,
  puntuaciones ni análisis.
- **Español primero, i18n preparada:** todos los textos en un diccionario; los nombres de campeón
  dependen del locale de Data Dragon.

## 2. Sistema de diseño

### 2.1 Tokens

Definidos en `apps/desktop/tailwind.config.js` y `apps/desktop/src/index.css`.

| Token | Valor | Uso |
| --- | --- | --- |
| `bg` | `#010A13` | Fondo de aplicación |
| `surface` | `#0A1428` | Paneles |
| `surface2` | `#0D1B2E` | Tarjetas, campos |
| `line` | `#1E283D` | Separadores y bordes |
| `ink` | `#F0E6D2` | Texto principal (crema) |
| `muted` | `#A09B8C` | Texto secundario (cálido) |
| `blue` | `#0AC8B9` | Lado azul (turquesa) |
| `blueSoft` | `#06322F` | Fondos de lado azul |
| `red` | `#E84057` | Lado rojo |
| `redSoft` | `#3A121B` | Fondos de lado rojo |
| `gold` | `#C89B3C` | Ornamentos y recomendación principal |
| `goldSoft` | `#E6C77A` | Realce de latón |
| `goldDeep` | `#785A28` | Latón apagado, foco |
| `success` | `#3DDC97` | Fortaleza / dato confirmado |
| `warning` | `#E5A83C` | Dato parcial |
| `danger` | `#E84057` | Error / carencia |

**Tipografía:** `Cinzel` (SIL OFL, empaquetada en `public/fonts`) para títulos, encabezados y las
etiquetas `.eyebrow`; `Inter` o la sans del sistema para el cuerpo. Cinzel tiene versalitas
naturales en minúscula, lo que da el registro inscripcional del cliente sin forzar mayúsculas.
Números con `font-variant-numeric: tabular-nums`. Espaciado en múltiplos de 4.

**Radios:** `1–3 px` en toda la escala (`borderRadius` del tema). Las formas son rectas o con la
esquina cortada vía `clip-path` (clases `.chip`, `.portrait`); `.orb` es la excepción redonda.

**Fondo:** nada de radiales de color. Celosía diagonal hextech tenue fija sobre `#010A13` más un
resplandor dorado cenital, definido en `body`.

### 2.2 Componentes base

Clases en `index.css`:

- `.panel` — rectángulo `surface` con **cantonaduras de latón** en las cuatro esquinas (ocho
  filetes de fondo) y sombra profunda. `.panel-quiet` para bloques secundarios.
- `.eyebrow` — etiqueta de sección en Cinzel versalitas, `letter-spacing` amplio, en dorado.
- `.rule` — filete ornamental con rombo al centro.
- `.btn` con variantes `.btn-ghost`, `.btn-gold` (degradado de latón), `.btn-blue`, `.btn-red`.
- `.field` — inputs rectos con borde `line` y foco dorado.
- `.chip` — etiqueta con **esquina cortada**.
- `.bar` — barra plana con borde, no píldora; `.portrait` — retrato con esquina cortada; `.orb` —
  único círculo, reservado a iconos de runa.

Componentes React: `SidePanel` (azul/rojo), `ChampionSlot`, `BanRow`, `RoleBadge`, `ScoreBadge`,
`ConfidenceBadge`, `AnalysisBar` (con intervalo), `DataStatus`, `EmptyState`, `ErrorBanner`,
`Drawer`, `Toast`.

- Los iconos de rol son SVG propios o un set con licencia clara; no se depende de imágenes
  remotas.
- Los retratos se sirven desde la caché local; mientras cargan, un placeholder neutro (nunca un
  retrato de otro campeón).

## 3. Arquitectura de pantallas

```text
Inicio
├─ Nuevo draft ──────────────► Simulador
├─ Continuar draft ──────────► Simulador (sesión guardada)
├─ Draft de SoloQ ───────────► Modo SoloQ (sincronizado con el cliente)
├─ Análisis de composición ──► Laboratorio de análisis
├─ Estadísticas ─────────────► Explorador de datos
├─ Configuración ────────────► Ajustes
└─ Datos / Acerca de ────────► Estado de fuentes y licencias
```

### 3.1 Inicio

- Estado del parche en la cabecera ("Parche 16.23") y aviso discreto de datos.
- Acción principal: **Empezar como Azul** o **Empezar como Rojo**; debajo, **Draft de SoloQ**.
- Sesiones recientes con lado, progreso y fecha.
- **Una sola tarjeta de datos, en lenguaje llano.** Muestra cuántos campeones hay, cuántos tienen
  rol conocido, cuántos tienen perfil estratégico para análisis de composición y el estado ("Listo" /
  "Preparando datos"). Si faltan los datos de análisis, la app los importa sola al arrancar porque el
  piloto viene empaquetado; si algo falla queda el botón **Importar datos**. No se pide ninguna
  importación para jugar.
- Lo técnico vive en **Opciones avanzadas** (desplegable cerrado por defecto): actualizar el catálogo
  de Data Dragon, recargar el piloto inferido, importar un conjunto revisado por `loldraft-curate`,
  procedencia de identidad/roles/perfiles, última actualización y avisos de datos.
- Tarjeta de actualizaciones: versión instalada, origen del canal (por defecto la última
  release de GitHub; también carpeta local o URL), "Buscar actualizaciones" y, si hay una más
  nueva, "Actualizar a X": descarga, verifica el `sha256` y aplica el instalador. Detalle en
  [`11-instalacion-actualizaciones.md`](./11-instalacion-actualizaciones.md).
- **Estadísticas observadas** como desplegable opcional: importa un JSON o CSV local, muestra los
  datasets con cola, parche, filas, fuente y licencia, permite activar uno por cola y borrar los
  antiguos. Las filas inválidas de un CSV aparecen en cuarentena con línea y motivo. Sin estos datos
  la app recomienda igual, con el perfil estratégico.
- **Sin tarjeta de builds en Inicio:** el flujo principal de SoloQ no requiere importar objetos ni
  runas. El backend conserva los comandos de builds importadas como función opcional para quien ya
  tenga un dataset propio; no se muestran como paso necesario.
- Sin tarjetas de estadísticas inventadas. Si no hay datos, se explica qué falta y cómo obtenerlos.

### 3.2 Simulador

Layout de escritorio (≥ 1280 px):

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Parche 16.22 · Formato estándar · Lado azul · Datos ✓ · [Deshacer] [Rehacer] │
├───────────────────────┬──────────────────────────┬───────────────────────────┤
│ AZUL                  │     SECUENCIA DEL DRAFT  │ ROJO                      │
│                       │                          │                           │
│ Picks                 │  B1 ban  ✔               │ Picks                     │
│  [slot] [slot] ...    │  R1 ban  ✔               │  [slot] [slot] ...        │
│  rol / campeón        │  R2 ban  ✔               │  rol / campeón            │
│                       │  B2 ban  ◀ turno         │                           │
│ Bans                  │  ...                     │ Bans                      │
│  [x] [x] [x] [x] [x]  │  20 acciones             │  [x] [x] [x] [x] [x]      │
│                       │                          │                           │
│ Identidad: engage     │  Pick actual: azul B2    │ Identidad: poke/siege     │
│ Confianza: 72 %       │  Quedan 14 acciones      │ Confianza: 64 %           │
├───────────────────────┴──────────────────────────┴───────────────────────────┤
│ Buscar [_________]  Rol [Todos ▾]  Arquetipo [Todos ▾]  Solo disponibles ☑  │
│ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ... 173 campeones                        │
│ │img │ │img │ │img │ │img │ │img │                                          │
│ └────┘ └────┘ └────┘ └────┘ └────┘                                          │
├───────────────────────────────────────────────┬──────────────────────────────┤
│ RECOMENDACIONES                               │ ANÁLISIS                     │
│ 1. Campeón A  87  ↑ engage +0.31              │ Fortalezas / carencias       │
│    "Cubre engage y añade daño mágico"         │ Teamfight  ███████░░ 72      │
│ 2. Campeón B  81  …                           │ Engage    ████░░░░░ 41       │
│ ...                                           │ ...                          │
│ [Ver explicación completa]                    │ [Comparar equipos]           │
└───────────────────────────────────────────────┴──────────────────────────────┘
```

Comportamiento:

- **Zona superior:** parche, formato, lado, estado de datos, undo/redo. El parche es informativo;
  cambiarlo exige iniciar/editar la configuración del draft.
- **Paneles de equipo:** picks con retrato, nombre, rol asignado y confianza del rol. Bans en una
  fila compacta. El rol se puede cambiar con un desplegable (flex picks).
- **Secuencia:** 20 acciones agrupadas por fase; la actual se resalta; las pasadas se pueden
  inspeccionar; no se puede saltar a una acción futura.
- **Identidad de composición:** etiqueta principal ("engage", "poke/siege", "frontline DPS"...) con
  confianza. Si no hay identidad clara, se dice.
- **Selector:** búsqueda por nombre, filtro por rol, arquetipo, disponibilidad; orden alfabético por
  defecto y opción "según recomendación". Los campeones no disponibles se muestran atenuados con el
  motivo (baneado/picado) y no se pueden seleccionar.
- **Recomendaciones:** lista ordenada; la primera con énfasis dorado. Cada tarjeta muestra
  puntuación, rol, confianza y 2–3 motivos. Al expandir: contribuciones, sinergias, matchups,
  carencias y riesgos. Si hay un dataset observado activo para la cola, se muestra su procedencia
  (id, versión, cola, parche, filas, fuente y licencia) y el motivo de potencia indica percentil,
  winrate ajustado y muestra. Si no lo hay, se dice explícitamente que la señal de potencia queda
  fuera; nunca se usa el dataset de otra cola.
- **Análisis:** resumen visual de ambas composiciones con intervalos; pestañas "Fortalezas",
  "Carencias", "Condiciones de victoria", "Matchups". No se muestran números sin contexto.
- **Detalle de campeón:** drawer lateral al hacer clic en un retrato; no abandona el simulador.
  Incluye arquetipos, traits, roles, estadísticas (con `n`, parche y fuente) y sinergias.

#### 3.2.1 Modo SoloQ

Pantalla aparte del simulador competitivo, pensada para responder a una sola
pregunta: qué pick encaja mejor en el turno propio de una partida de ranked.

```text
Tu situación ........ lado · turno de pick (1-5) · rol opcional
Draft ............... 4 huecos aliados + tu pick, 5 rivales y 10 baneos
Sincronización ...... automática cada 2 s (se puede pausar)
Acción .............. "Ver mejor pick" (una vez abierto, se recalcula solo)
Resultado ........... tarjeta del mejor pick + panel de recomendaciones
Estado .............. "Cliente conectado" / "cerrado" / "fuera de champ select"
```

- Los huecos se rellenan solos desde el cliente; cada uno abre un buscador de
  campeones filtrado a los disponibles y no se pueden repetir campeones.
- Cuando el cliente bloquea tu campeón, la tarjeta «Tu pick» muestra
  «Bloqueado · turno N» y el campeón deja de ser candidato.
- Solo se aplica un estado cuando cambia: una respuesta idéntica no invalida la
  recomendación visible. Un fallo de lectura tampoco borra el draft.
- **El análisis se queda abierto:** tras pulsar "Ver mejor pick", el panel
  conserva el resultado y se recalcula solo cuando cambia el draft o el
  cliente, sin volver a pulsar. Mientras llega el cálculo nuevo se mantiene el
  anterior con el aviso "Calculando…". "Detener" apaga la actualización
  automática. Si tu pick ya está bloqueado, el panel lo explica y espera al
  siguiente draft.
- Antes de abrirlo, cualquier cambio descarta el resultado anterior: nunca se
  presenta una recomendación como si correspondiera a un estado que ya no
  existe.
- Los baneos se leen del cliente como dato **importante**: el motor no propone
  campeones baneados. Si el cliente no los expone, la interfaz lo advierte.
- Junto al pick (propio si ya está bloqueado; si no, el mejor pick sugerido) aparecen dos paneles
  separados, **Objetos** y **Runas**, con iconos y nombres en español. Los objetos se ordenan como
  inicio, botas, núcleo (orden de compra) y situacionales; las runas muestran la página principal y
  alternativas con runa clave, ramas y fragmentos.
- La base sale de una **plantilla curada por campeón** (inicio, botas, núcleo, situacionales y runas).
  El **inicio se ajusta al rol real**: un campeón flexible jugado de support recibe Atlas mundial y uno
  jugado de jungla recibe una mascota, en vez del inicio de su carril habitual. Cuando el campeón tiene
  un **núcleo propio**, la interfaz lo marca como «Núcleo propio»; si no, usa
  el núcleo de su familia. Si el campeón no tiene plantilla, se aplican **reglas por función** y se
  avisa. Las botas y los
  situacionales se ajustan a las amenazas del rival (daño físico/mágico, CC duro, sustain, tanques,
  burst, poke, engage, movilidad…). Un objeto marcado como situacional no aparece si el rival no
  presenta la amenaza que contrarresta, y no se mezclan objetos de daño físico y mágico en campeones
  claramente inclinados a un tipo. Cada sugerencia explica su función, la amenaza que responde y el
  encaje con el campeón; no usa winrates ni builds importadas.
- Una tira de **picks recomendados** con retratos y ajuste queda visible sobre la build para localizar
  rápido al resto de candidatos, y cada rival leído enlaza a su página pública de **CounterStats**
  (fuente externa: la app no copia ni redistribuye sus datos). Si el campeón no tiene perfil, se avisa
  de que solo se usan sus tags de Riot; si no hay rivales leídos, se dice que el encaje es solo del
  campeón.
- Detalle del contrato y límites en [`10-modo-soloq.md`](./10-modo-soloq.md).

### 3.3 Laboratorio de análisis

- Selección libre de dos composiciones (5 + 5) sin seguir el orden del draft.
- Útil para estudiar drafts históricos o composiciones hipotéticas.
- Mismos paneles de análisis y comparación.
- No muestra recomendaciones de draft si no hay una secuencia de acciones; puede mostrar
  "sustituciones sugeridas" como análisis, no como pick.

### 3.4 Estadísticas

- Filtros: parche, cola (solo queue/pro), tier, región, rol, campeón.
- Tabla ordenable y gráficos simples (barras/líneas). Sin mapas de calor decorativos.
- Cada cifra muestra `n`, fuente y fecha.
- Si no hay datos para un filtro: estado vacío con explicación, nunca una tabla de ceros.
- Comparación de campeones lado a lado.
- Exportar CSV de la vista actual.

### 3.5 Configuración

Secciones:

1. **Draft:** formato, lado por defecto, orden de acciones (solo lectura si el formato es fijo),
   comportamiento de undo/redo.
2. **Datos:** fuente activa, prioridad pro/solo queue, parche, actualización manual, fecha de última
   actualización, importar archivo, borrar datasets.
3. **Motor:** sliders de prioridad de dimensiones y fuente de estadísticas, con preset
   "Competitivo", "SoloQ", "Equilibrado"; botón "Restaurar".
4. **Apariencia:** tema (oscuro por defecto; claro opcional más adelante), densidad, idioma.
5. **Avanzado:** pesos internos solo en modo experto, con aviso y exportación de la configuración.

Cada cambio de pesos muestra una vista previa del efecto en el draft actual antes de aplicar.

### 3.6 Datos / Acerca de

- Tarjetas por fuente: nombre, licencia, última sincronización, estado, filas, errores.
- Atribuciones completas y aviso de no afiliación con Riot.
- Checksum del dataset activo.
- Botón "Exportar informe de datos".

## 4. Estados y feedback

| Situación | UI |
| --- | --- |
| Cargando catálogo | Skeletons, no campeones falsos |
| Sin datos de DDragon | Estado vacío con acción "Sincronizar" |
| Perfil estratégico incompleto | Badge "Perfil pendiente"; análisis con intervalo |
| Sin estadísticas del parche | "Sin datos para 16.22"; no se usan datos de otro parche sin avisar |
| Modo offline | Banner "Sin conexión; usando datos del {fecha}" |
| Error de fuente | Banner con código, reintento y enlace al log |
| Acción inválida | Toast breve; el estado no cambia |
| Confianza baja | Badge ámbar "Datos limitados" y explicación |
| Draft completo | Resumen y botón "Guardar análisis" |

Los errores nunca bloquean la navegación. Un fallo de red no impide seguir simulando con los datos
locales.

## 5. Interacción y atajos

- `Ctrl/Cmd + Z` deshacer; `Ctrl/Cmd + Shift + Z` o `Ctrl/Cmd + Y` rehacer.
- `/` enfoca la búsqueda de campeones.
- Un clic selecciona al campeón; `Enter` o el botón «Confirmar» aplica la acción y `Esc` cancela la
  selección. `Esc` también cierra el drawer.
- La navegación de la cuadrícula con flechas queda pendiente; hoy se usan Tab y la búsqueda.
- El turno actual se anuncia con `aria-live="polite"`.
- Los atajos no se activan mientras se escribe en un campo.

## 6. Accesibilidad

- Contraste mínimo 4.5:1 para texto; 3:1 para elementos grandes.
- El color de lado no es el único indicador: siempre hay etiqueta "Azul"/"Rojo" e icono.
- Foco visible en todos los controles; navegación completa por teclado.
- Los gráficos tienen equivalente textual (tabla o lista).
- `prefers-reduced-motion` desactiva transiciones.
- Los badges de confianza incluyen texto, no solo un color.
- Los retratos tienen `alt` con el nombre del campeón; los decorativos, `alt=""`.

## 7. Responsive

- **≥ 1280 px:** tres columnas (equipos a los lados; turno y selector en el centro), secuencia
  compacta de 20 celdas sobre la fila y paneles de recomendaciones/cobertura/datos en tres columnas.
- **1024–1279 px:** mismas tres columnas con anchos mínimos; los paneles inferiores pasan a dos
  columnas y el selector mantiene la altura visible.
- **< 1024 px:** una columna; la secuencia se desplaza horizontalmente y el selector queda debajo de
  los equipos.
- La ventana mínima es 1180 × 720. En esa medida el turno actual y el selector de campeones siguen
  visibles sin desplazamiento vertical; el análisis inferior requiere scroll.
- No se promete una experiencia móvil completa: es una app de escritorio.

## 8. Rendimiento percibido

- Imágenes lazy con `loading="lazy"` y decodificación asíncrona; caché local.
- La cuadrícula de 173 campeones se renderiza sin virtualización; si se mide un problema, se añade.
- Las recomendaciones se recalculan al cambiar el draft; el comando debe responder en < 100 ms
  percibidos. Si tarda más, se muestra un indicador y se cancela el cálculo anterior.
- Evitar re-renderizar toda la cuadrícula al cambiar una recomendación: memoización por campeón.
- El análisis se actualiza con transición corta; no se animan barras durante un cálculo pesado.

## 9. Contenido y microcopy

- "Puntuación de ajuste", no "probabilidad de victoria".
- "Datos limitados" en lugar de "poco fiable" (menos alarmista y más preciso).
- "Perfil pendiente" en lugar de "sin datos" cuando el campeón existe pero no está curado.
- "Cubre engage" / "Aporta engage" en lugar de "tiene engage alto".
- Los motivos siempre incluyen el "por qué": "Cubre la carencia de engage (0.30 → 0.61) y añade
  daño mágico a un equipo con 82 % físico".
- No se usan signos de exclamación ni lenguaje de apuestas.

## 10. Lo que la UI no hará

- No mostrar una barra de winrate como argumento principal.
- No rellenar huecos con valores medios o inventados.
- No ocultar la confianza ni la fuente.
- No permitir editar pesos sin mostrar su efecto.
- No mezclar datos de solo queue y profesionales sin etiqueta.
- No usar animaciones o sonidos que dificulten el análisis.
