//! Adaptadores de fuentes externas. No escriben en SQLite: devuelven datos
//! normalizados para que la capa de aplicación los valide y persista.

pub mod ddragon;
pub mod error;
pub mod lcu;
pub mod live;

pub use ddragon::{identities_from_champion_json, DdragonClient};
pub use error::SourceError;
pub use lcu::{
    draft_from_session, find_lockfile, parse_lockfile, queue_id_from_gameflow, ChampSelectDraft,
    LcuClient, LcuCredentials, LcuError,
};
pub use live::{parse_all_game_data, LiveClient, LiveError, LiveGame, LivePlayer, MAYHEM_QUEUE_ID};
