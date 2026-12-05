# 12 — Modo ARAM: Caos

ARAM: Caos (Mayhem) es un modo sin runas y sin carriles. La app adapta la
recomendación de objetos y añade una lista de aumentos priorizados por el
campeón propio y la composición rival.

## Alcance

- Se elige **un campeón propio** y hasta **cinco rivales**. No hay bando, turnos
  ni baneos.
- **Objetos:** inicio limitado a los Guardianes (Cuerno, Orbe, Espada y Martillo),
  botas, núcleo y situacionales. Quedan excluidos los inicios de carril, jungla
  y support.
- **Aumentos:** lista ordenada por encaje. No hay runas: en ARAM: Caos están
  desactivadas.
- **Sin datos inventados:** no se promete una probabilidad de que un aumento
  salga; las ofertas de la partida son aleatorias.

## Seguimiento en vivo

Con una partida abierta, la app lee la **Live Client Data API** local
(`https://127.0.0.1:2999/liveclientdata/allgamedata`) cada tres segundos y
rellena tu campeón y los cinco rivales sola. Es el equivalente al draft en vivo
de SoloQ, pero para lo que ya estás jugando.

- Solo aplica la lectura cuando el modo es ARAM: Caos. La cola 2400 del cliente
  y el modo interno `KIWI` identifican el modo; una partida de ARAM normal (cola
  450) o de la Grieta no reemplaza la composición manual.
- La lectura es de solo lectura: no envía acciones al juego.
- Si el cliente está cerrado o no hay partida, se conserva lo elegido a mano.
- «Seguimiento pausado» detiene las lecturas; «Actualizar» fuerza una.

## Procedencia de los datos

| Dato | Fuente | Uso |
| --- | --- | --- |
| Lista de aumentos del modo | CommunityDragon `augment-lists.json` (`KIWI_JADE`) | Universo de aumentos del parche |
| Nombre, rareza y etiquetas | CommunityDragon `cherry-augments.json` (es_es) | Identidad y etiquetas oficiales de Riot |
| Icono | CommunityDragon `assets/ux/{cherry,kiwi}/augments/icons` | Imagen local en `apps/desktop/public/augments` |
| Función, encaje y contramedidas | Curación propia en `scripts/aram-augment-curation.json` | Puntuación y explicación |
| Núcleo, botas y situacionales | METAsrc, builds de ARAM: Caos por campeón | Base de la build y orden de compra |

El catálogo de aumentos generado vive en
`crates/loldraft-engine/data/aram-augments-v1.json` y se valida al cargar. Los
aumentos sin función curada se conservan con su rareza y etiquetas oficiales,
pero **no se puntúan ni se presentan como recomendación**.

El catálogo de builds vive en
`crates/loldraft-engine/data/aram-builds-v1.json`. La app enseña el nombre de la
build y un enlace a su ficha de METAsrc. Si un campeón no tiene build de Caos, se
usa su plantilla curada de SoloQ como respaldo; si tampoco existe, se aplican
las reglas por función. Las builds de METAsrc son la base del núcleo y las botas;
los situacionales siguen adaptándose a las amenazas leídas del rival.

Los objetos exclusivos de ARAM se marcan con `aram_only` en
`crates/loldraft-engine/data/items-v1.json` para que nunca aparezcan en la
Grieta.

## Reglas de puntuación

- El **núcleo y las botas** respetan el orden de compra de la build de Caos. No
  se reordenan por tags Riot: por eso Nilah recibe crítico y no objetos de
  asesino.
- El **núcleo curado se conserva entero** aunque su daño no coincida con los
  tags del campeón. Las variantes legítimas del modo (Kai'Sa AP, Volibear AP o
  Shaco AP) mantienen sus objetos; el filtro de coherencia de daño solo se
  aplica a los situacionales.
- Los **situacionales** reutilizan el encaje funcional del motor: perfil
  estratégico del campeón (o tags Riot si no hay perfil), coherencia de daño y
  amenazas confirmadas del rival.
- Los aumentos usan `0.08 + 0.55·encaje + 0.27·amenaza + 0.10·rareza`, con la
  rareza solo como desempate. Sin encaje ni amenaza no se muestran.
- Cada aumento explica su función, las amenazas que responde y el encaje con el
  campeón. La rareza se muestra como contexto, no como recomendación.

## Regenerar los catálogos

```bash
node scripts/sync-aram-augments.mjs
node scripts/sync-aram-builds.mjs
```

El script descarga la lista del parche, fusiona la curación, valida etiquetas de
encaje y amenazas, y vuelve a descargar los iconos que falten. Para no tocar
red durante una prueba:

```bash
node scripts/sync-aram-augments.mjs --no-icons
```

El sincronizador de builds consulta la ficha de ARAM: Caos de cada campeón,
traduce los objetos por su identificador de Riot al catálogo local y descarta
cualquier objeto que no exista en LolDraft. Para probar unos campeones concretos:

```bash
node scripts/sync-aram-builds.mjs --champions=nilah,jinx,ahri
```
