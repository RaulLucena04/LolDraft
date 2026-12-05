//! Lectura de la partida en curso a través de la Live Client Data API.
//!
//! Mientras hay una partida abierta, el cliente de League of Legends expone un
//! HTTP local en `https://127.0.0.1:2999` con el estado en vivo: modo, mapa y
//! los diez jugadores con su campeón y equipo. Es la única fuente local que
//! conoce a los rivales en ARAM antes de terminar la partida.
//!
//! Solo lectura: este módulo no envía nada al juego ni persiste datos.

use serde::Deserialize;
use std::time::Duration;

/// Puerto fijo de la Live Client Data API durante una partida.
pub const LIVE_CLIENT_URL: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";

/// Cola de ARAM: Caos (Mayhem) en el cliente de League of Legends.
pub const MAYHEM_QUEUE_ID: u64 = 2400;

#[derive(Debug, thiserror::Error)]
pub enum LiveError {
    #[error("no hay una partida de League of Legends en curso")]
    NotInGame,
    #[error("no se pudo conectar con la partida: {0}")]
    Transport(String),
    #[error("la partida respondió con estado {0}")]
    Http(u16),
    #[error("respuesta inesperada de la partida: {0}")]
    InvalidData(String),
}

/// Jugador de la partida ya normalizado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LivePlayer {
    /// Nombre visible del campeón (`championName`).
    pub champion_name: String,
    /// Nombre interno (`rawChampionName`), útil cuando el visible no coincide.
    pub raw_champion_name: String,
    /// `ORDER` o `CHAOS`.
    pub team: String,
    pub is_bot: bool,
}

/// Estado de la partida en curso.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveGame {
    /// Modo interno del cliente. `KIWI` es ARAM: Caos (Mayhem).
    pub game_mode: String,
    pub map_number: u32,
    pub game_time_seconds: u32,
    /// Tu campeón, si se pudo identificar al jugador activo.
    pub own_champion: Option<String>,
    pub allies: Vec<LivePlayer>,
    pub enemies: Vec<LivePlayer>,
}

impl LiveGame {
    /// ARAM: Caos se llama `KIWI` dentro del cliente.
    pub fn is_mayhem(&self) -> bool {
        self.game_mode.eq_ignore_ascii_case("KIWI")
    }

    /// ARAM normal, por si el modo se etiqueta de otra forma.
    pub fn is_aram(&self) -> bool {
        self.is_mayhem() || self.game_mode.eq_ignore_ascii_case("ARAM") || self.map_number == 12
    }
}

pub struct LiveClient {
    http: reqwest::Client,
}

impl Default for LiveClient {
    fn default() -> Self {
        Self::new()
    }
}

impl LiveClient {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            // El juego usa un certificado autofirmado en 127.0.0.1.
            .danger_accept_invalid_certs(true)
            .timeout(Duration::from_secs(2))
            .build()
            .unwrap_or_default();
        Self { http }
    }

    /// Lee `allgamedata` y lo normaliza. Devuelve `NotInGame` si el puerto no
    /// responde, que es lo habitual fuera de partida.
    pub async fn all_game_data(&self) -> Result<LiveGame, LiveError> {
        let response = self
            .http
            .get(LIVE_CLIENT_URL)
            .send()
            .await
            .map_err(|error| {
                if error.is_connect() || error.is_timeout() {
                    LiveError::NotInGame
                } else {
                    LiveError::Transport(error.to_string())
                }
            })?;
        if !response.status().is_success() {
            return Err(LiveError::Http(response.status().as_u16()));
        }
        let text = response
            .text()
            .await
            .map_err(|error| LiveError::Transport(error.to_string()))?;
        parse_all_game_data(&text)
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAllGameData {
    game_data: RawGameData,
    active_player: Option<RawActivePlayer>,
    #[serde(default)]
    all_players: Vec<RawPlayer>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGameData {
    #[serde(default)]
    game_mode: String,
    #[serde(default)]
    map_number: u32,
    #[serde(default)]
    game_time: f32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawActivePlayer {
    #[serde(default)]
    summoner_name: String,
    #[serde(default)]
    riot_id: String,
    #[serde(default)]
    riot_id_game_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPlayer {
    #[serde(default)]
    champion_name: String,
    #[serde(default)]
    raw_champion_name: String,
    #[serde(default)]
    team: String,
    #[serde(default)]
    is_bot: bool,
    #[serde(default)]
    summoner_name: String,
    #[serde(default)]
    riot_id: String,
    #[serde(default)]
    riot_id_game_name: String,
}

/// Convierte el JSON de `allgamedata` en el estado normalizado.
pub fn parse_all_game_data(text: &str) -> Result<LiveGame, LiveError> {
    let raw: RawAllGameData =
        serde_json::from_str(text).map_err(|error| LiveError::InvalidData(error.to_string()))?;
    if raw.game_data.game_mode.trim().is_empty() {
        return Err(LiveError::InvalidData(
            "la partida no indica `gameMode`".to_string(),
        ));
    }

    let own = raw.active_player.as_ref().and_then(|active| {
        raw.all_players
            .iter()
            .find(|player| is_active_player(active, player))
    });
    let own_team = own.map(|player| player.team.as_str());
    let own_champion = own.and_then(champion_identity);

    let mut allies = Vec::new();
    let mut enemies = Vec::new();
    for player in &raw.all_players {
        let Some(team) = own_team else {
            break;
        };
        let target = if player.team == team {
            &mut allies
        } else {
            &mut enemies
        };
        target.push(LivePlayer {
            champion_name: player.champion_name.clone(),
            raw_champion_name: player.raw_champion_name.clone(),
            team: player.team.clone(),
            is_bot: player.is_bot,
        });
    }

    Ok(LiveGame {
        game_mode: raw.game_data.game_mode,
        map_number: raw.game_data.map_number,
        game_time_seconds: raw.game_data.game_time.max(0.0) as u32,
        own_champion,
        allies,
        enemies,
    })
}

fn is_active_player(active: &RawActivePlayer, player: &RawPlayer) -> bool {
    let pairs = [
        (active.riot_id.as_str(), player.riot_id.as_str()),
        (active.summoner_name.as_str(), player.summoner_name.as_str()),
        (
            active.riot_id_game_name.as_str(),
            player.riot_id_game_name.as_str(),
        ),
    ];
    pairs
        .iter()
        .any(|(left, right)| !left.is_empty() && left.eq_ignore_ascii_case(right))
}

fn champion_identity(player: &RawPlayer) -> Option<String> {
    // El nombre visible llega localizado (en un cliente coreano, `닐라`). El
    // interno (`game_character_displayname_Nilah`) sí es estable y sirve para
    // cruzar con el catálogo en cualquier idioma.
    let raw = player.raw_champion_name.trim();
    if !raw.is_empty() {
        return Some(raw.to_string());
    }
    let name = player.champion_name.trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAYHEM: &str = r#"{
        "activePlayer": {
            "summonerName": "Reeler",
            "riotId": "Reeler#RR1",
            "riotIdGameName": "Reeler"
        },
        "allPlayers": [
            {
                "championName": "Aatrox",
                "rawChampionName": "game_character_displayname_Aatrox",
                "team": "ORDER",
                "summonerName": "Reeler",
                "riotId": "Reeler#RR1",
                "riotIdGameName": "Reeler"
            },
            {
                "championName": "Ahri",
                "rawChampionName": "game_character_displayname_Ahri",
                "team": "ORDER",
                "summonerName": "Ally",
                "riotId": "Ally#EUW",
                "riotIdGameName": "Ally"
            },
            {
                "championName": "MonkeyKing",
                "rawChampionName": "game_character_displayname_MonkeyKing",
                "team": "CHAOS",
                "summonerName": "Enemy",
                "riotId": "Enemy#EUW",
                "riotIdGameName": "Enemy"
            }
        ],
        "gameData": {
            "gameMode": "KIWI",
            "gameTime": 125.7,
            "mapName": "Map12",
            "mapNumber": 12
        }
    }"#;

    #[test]
    fn reads_mayhem_and_separates_own_team_from_enemies() {
        let game = parse_all_game_data(MAYHEM).expect("partida válida");
        assert_eq!(game.game_mode, "KIWI");
        assert!(game.is_mayhem());
        assert!(game.is_aram());
        assert_eq!(game.game_time_seconds, 125);
        assert_eq!(
            game.own_champion.as_deref(),
            Some("game_character_displayname_Aatrox")
        );
        assert_eq!(game.allies.len(), 2);
        assert_eq!(game.enemies.len(), 1);
        assert_eq!(game.enemies[0].champion_name, "MonkeyKing");
    }

    #[test]
    fn a_localized_client_still_exposes_the_internal_champion_name() {
        let json = MAYHEM
            .replace(
                r#""championName": "Aatrox""#,
                r#""championName": "아트록스""#,
            )
            .replace(
                r#""championName": "MonkeyKing""#,
                r#""championName": "오공""#,
            );
        let game = parse_all_game_data(&json).expect("partida válida");
        assert_eq!(
            game.own_champion.as_deref(),
            Some("game_character_displayname_Aatrox")
        );
        assert_eq!(
            game.enemies[0].raw_champion_name,
            "game_character_displayname_MonkeyKing"
        );
    }

    #[test]
    fn falls_back_to_summoner_name_when_riot_id_is_missing() {
        let json = MAYHEM.replace(
            r#""riotId": "Reeler#RR1", "riotIdGameName": "Reeler""#,
            r#""riotIdGameName": "Reeler""#,
        );
        let game = parse_all_game_data(&json).expect("partida válida");
        assert_eq!(
            game.own_champion.as_deref(),
            Some("game_character_displayname_Aatrox")
        );
        assert_eq!(game.enemies.len(), 1);
    }

    #[test]
    fn a_response_without_game_mode_is_rejected() {
        let error = parse_all_game_data("{}").expect_err("sin gameMode");
        assert!(matches!(error, LiveError::InvalidData(_)));
    }
}
