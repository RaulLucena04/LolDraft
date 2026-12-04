//! ARAM: Caos (Mayhem): objetos adaptados y aumentos priorizados.
//!
//! En este modo las runas están desactivadas y los objetos de inicio son los
//! Guardianes. La recomendación reutiliza el mismo encaje funcional del motor
//! de objetos (perfil del campeón, tags Riot y amenazas del rival) y añade una
//! lista de aumentos ordenada por encaje.
//!
//! Los aumentos sin curación propia no se puntúan: se conservan en el catálogo
//! con su rareza y sus etiquetas oficiales de Riot, pero no se presentan como
//! una recomendación estratégica. El catálogo no inventa efectos: el nombre, la
//! rareza, las etiquetas y el icono vienen de CommunityDragon; el texto de
//! función es curación de LolDraft.

use super::{
    clamp_unit, counter_score, damage_compatible, detect_threats, item_suggestion, sort_items,
    validate_counters, validate_fit, validate_unit_weight, weighted_affinity, Affinity, FitWeight,
    ItemCatalog, ItemEntry, ItemSlot, ItemSuggestion, LoadoutReason, ProfileSource, ThreatSignal,
    ThreatWeight, LOADOUT_RULES_VERSION,
};
use crate::analysis::TeamAnalysis;
use crate::profile::ChampionProfile;
use loldraft_domain::ChampionKey;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::OnceLock;

#[cfg(test)]
#[path = "aram_tests.rs"]
mod tests;

/// Versión del esquema del catálogo de aumentos.
pub const ARAM_AUGMENT_SCHEMA: &str = "1";
/// Versión de las reglas que puntúan objetos y aumentos de ARAM.
pub const ARAM_RULES_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AugmentRarity {
    Silver,
    Gold,
    Prismatic,
}

impl AugmentRarity {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Silver => "silver",
            Self::Gold => "gold",
            Self::Prismatic => "prismatic",
        }
    }

    pub fn label_es(self) -> &'static str {
        match self {
            Self::Silver => "Plata",
            Self::Gold => "Oro",
            Self::Prismatic => "Prismático",
        }
    }

    /// Peso de rareza usado solo para desempatar aumentos con el mismo encaje.
    fn baseline(self) -> f32 {
        match self {
            Self::Silver => 0.0,
            Self::Gold => 0.5,
            Self::Prismatic => 1.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AugmentEntry {
    pub id: String,
    pub name: String,
    pub rarity: AugmentRarity,
    #[serde(default)]
    pub tags: Vec<String>,
    /// Nombre del archivo local en `apps/desktop/public/augments/`.
    pub icon: String,
    /// Qué hace el aumento. `None` si todavía no está curado.
    pub function: Option<String>,
    #[serde(default)]
    pub fit: Vec<FitWeight>,
    #[serde(default)]
    pub counters: Vec<ThreatWeight>,
    #[serde(default)]
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AugmentCatalog {
    pub schema: String,
    pub version: String,
    pub source: String,
    pub license: String,
    #[serde(rename = "augmentCount")]
    pub augment_count: usize,
    #[serde(rename = "curatedCount")]
    pub curated_count: usize,
    pub augments: Vec<AugmentEntry>,
}

impl AugmentCatalog {
    pub fn seed() -> Result<Self, super::ItemError> {
        let catalog: Self = serde_json::from_str(include_str!("../../data/aram-augments-v1.json"))?;
        catalog.validate()?;
        Ok(catalog)
    }

    pub fn validate(&self) -> Result<(), super::ItemError> {
        if self.schema != ARAM_AUGMENT_SCHEMA {
            return Err(super::ItemError::UnsupportedSchema {
                found: self.schema.clone(),
                expected: ARAM_AUGMENT_SCHEMA,
            });
        }
        if self.version.trim().is_empty() {
            return Err(super::ItemError::EmptyText {
                section: "aumentos",
                id: "catálogo".to_string(),
                field: "version",
            });
        }
        if self.source.trim().is_empty() {
            return Err(super::ItemError::EmptyText {
                section: "aumentos",
                id: "catálogo".to_string(),
                field: "source",
            });
        }
        if self.augments.is_empty() {
            return Err(super::ItemError::NoAugments);
        }
        if self.augment_count != self.augments.len() {
            return Err(super::ItemError::InvalidParams(
                "augmentCount no coincide con el número de aumentos",
            ));
        }
        let mut ids = HashSet::with_capacity(self.augments.len());
        let mut curated = 0;
        for augment in &self.augments {
            super::require_text("aumento", &augment.id, &augment.name)?;
            super::require_text("aumento", &augment.id, &augment.icon)?;
            if !ids.insert(augment.id.as_str()) {
                return Err(super::ItemError::DuplicateId {
                    section: "aumento",
                    id: augment.id.clone(),
                });
            }
            match &augment.function {
                Some(function) => {
                    super::require_text("aumento", &augment.id, function)?;
                    validate_fit("aumento", &augment.id, &augment.fit)?;
                    curated += 1;
                }
                None => {
                    if !augment.fit.is_empty() {
                        return Err(super::ItemError::InvalidParams(
                            "un aumento sin función no puede declarar encaje",
                        ));
                    }
                    if !augment.counters.is_empty() {
                        return Err(super::ItemError::InvalidParams(
                            "un aumento sin función no puede declarar contramedidas",
                        ));
                    }
                }
            }
            validate_counters("aumento", &augment.id, &augment.counters)?;
            validate_unit_weight("aumento", &augment.id, "rareza", augment.rarity.baseline())?;
            for tag in &augment.tags {
                super::require_text("aumento", &augment.id, tag)?;
            }
        }
        if self.curated_count != curated {
            return Err(super::ItemError::InvalidParams(
                "curatedCount no coincide con los aumentos curados",
            ));
        }
        Ok(())
    }

    pub fn augment(&self, id: &str) -> Option<&AugmentEntry> {
        self.augments.iter().find(|augment| augment.id == id)
    }
}

/// Catálogo de aumentos incluido en el binario.
pub fn aram_augment_catalog() -> &'static AugmentCatalog {
    static CATALOG: OnceLock<AugmentCatalog> = OnceLock::new();
    CATALOG.get_or_init(|| {
        AugmentCatalog::seed().expect("el catálogo de aumentos de ARAM debe ser válido")
    })
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AramParams {
    pub version: u32,
    pub min_augment_score: f32,
    pub augment_count: usize,
    pub core_count: usize,
    pub situational_count: usize,
}

impl Default for AramParams {
    fn default() -> Self {
        Self {
            version: 1,
            min_augment_score: 0.20,
            augment_count: 8,
            core_count: 3,
            situational_count: 4,
        }
    }
}

impl AramParams {
    pub fn validate(&self) -> Result<(), super::ItemError> {
        if self.version == 0 {
            return Err(super::ItemError::InvalidParams(
                "la versión debe ser mayor que cero",
            ));
        }
        if !self.min_augment_score.is_finite() || !(0.0..=1.0).contains(&self.min_augment_score) {
            return Err(super::ItemError::InvalidParams(
                "min_augment_score debe estar entre 0 y 1",
            ));
        }
        if self.augment_count == 0 || self.augment_count > 30 {
            return Err(super::ItemError::InvalidParams(
                "augment_count debe estar entre 1 y 30",
            ));
        }
        if self.core_count == 0 || self.core_count > 10 {
            return Err(super::ItemError::InvalidParams(
                "core_count debe estar entre 1 y 10",
            ));
        }
        if self.situational_count > 10 {
            return Err(super::ItemError::InvalidParams(
                "situational_count no puede superar 10",
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AugmentSuggestion {
    pub id: String,
    pub name: String,
    pub rarity: AugmentRarity,
    pub tags: Vec<String>,
    pub icon: String,
    pub function: String,
    pub notes: Vec<String>,
    pub score: f32,
    pub reasons: Vec<LoadoutReason>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AramLoadoutRecommendation {
    pub champion: ChampionKey,
    pub champion_name: String,
    pub starter: Option<ItemSuggestion>,
    pub boots: Option<ItemSuggestion>,
    pub core: Vec<ItemSuggestion>,
    pub situational: Vec<ItemSuggestion>,
    pub augments: Vec<AugmentSuggestion>,
    pub threats: Vec<ThreatSignal>,
    pub profile_source: ProfileSource,
    pub profile_inferred: bool,
    pub caveats: Vec<String>,
    pub catalog_version: String,
    pub augment_catalog_version: String,
    pub rules_version: String,
    pub augment_rules_version: String,
    pub augment_total: usize,
    pub augment_curated: usize,
    pub enemy_picks: usize,
    pub enemy_confidence: f32,
}

pub struct AramLoadoutRequest<'a> {
    pub champion: ChampionKey,
    pub champion_name: &'a str,
    pub riot_tags: &'a [String],
    pub profile: Option<&'a ChampionProfile>,
    pub enemy: Option<&'a TeamAnalysis>,
    pub enemy_picks: usize,
    pub catalog: &'a ItemCatalog,
    pub augments: &'a AugmentCatalog,
    pub params: &'a AramParams,
}

/// Calcula objetos y aumentos para ARAM: Caos.
///
/// No hay runas ni rol: los objetos se ordenan por encaje funcional y por las
/// amenazas del rival. El inicio se limita a los Guardianes.
pub fn recommend_aram_loadout(
    request: &AramLoadoutRequest<'_>,
) -> Result<AramLoadoutRecommendation, super::ItemError> {
    request.params.validate()?;
    let affinity = super::build_affinity(request.profile, request.riot_tags);
    let profile_source = if affinity.profile_cells > 0 {
        ProfileSource::Profile
    } else if !request.riot_tags.is_empty() {
        ProfileSource::RiotTags
    } else {
        ProfileSource::None
    };
    let profile_inferred = request.profile.is_some_and(super::profile_is_inferred);
    let threats = request.enemy.map(detect_threats).unwrap_or_default();

    let starter = best_guardian(request, &affinity, &threats, profile_source);
    let boots = best_boots(request, &affinity, &threats, profile_source);

    let mut identity = Vec::new();
    let mut extras = Vec::new();
    for entry in &request.catalog.items {
        if entry.slot != ItemSlot::Item
            || !aram_item_allowed(entry)
            || !damage_compatible(entry, &affinity)
        {
            continue;
        }
        let Some(suggestion) =
            item_suggestion(entry, &affinity, &threats, profile_source, 0.18, false)
        else {
            continue;
        };
        if super::item_fit(entry, &affinity) >= 0.15 {
            identity.push(suggestion);
        } else {
            extras.push(suggestion);
        }
    }
    sort_items(&mut identity);
    sort_items(&mut extras);
    let mut rest = identity.split_off(identity.len().min(request.params.core_count));
    let core = identity;
    rest.extend(extras);
    sort_items(&mut rest);
    let situational = rest
        .into_iter()
        .take(request.params.situational_count)
        .collect();

    let augments = recommend_augments(
        request.augments,
        &affinity,
        &threats,
        profile_source,
        request.params,
    );

    let mut caveats = vec![
        "ARAM: Caos no usa runas: esta pantalla solo recomienda objetos y aumentos.".to_string(),
        "El inicio se limita a los objetos de Guardián, que son los que se compran al empezar en ARAM."
            .to_string(),
    ];
    if profile_source == ProfileSource::RiotTags {
        caveats.push(format!(
            "No hay perfil estratégico de {}; el encaje se apoya en sus tags Riot ({}). No es una lectura curada del kit.",
            request.champion_name,
            request.riot_tags.join(", ")
        ));
    } else if profile_source == ProfileSource::None {
        caveats.push(format!(
            "No hay perfil ni tags de {}; no se puede calcular un encaje fiable.",
            request.champion_name
        ));
    }
    if profile_inferred {
        caveats.push(format!(
            "El perfil estratégico de {} es inferido (piloto), no curado: el encaje hereda esa incertidumbre.",
            request.champion_name
        ));
    }
    if request.enemy_picks == 0 {
        caveats.push(
            "No hay rivales leídos: los objetos y aumentos se ordenan solo por el encaje con tu campeón."
                .to_string(),
        );
    } else if request.enemy.is_none_or(|enemy| enemy.partial) {
        caveats.push(format!(
            "Lectura parcial del rival ({} picks): las amenazas sin perfil no cuentan como confirmadas.",
            request.enemy_picks
        ));
    }
    caveats.push(format!(
        "De {} aumentos del parche, {} tienen función curada y se puntúan; el resto solo conserva rareza y etiquetas oficiales de Riot.",
        request.augments.augment_count, request.augments.curated_count
    ));
    caveats.push(
        "La lista es una prioridad de encaje, no una probabilidad de que el aumento te salga: las ofertas de la partida son aleatorias."
            .to_string(),
    );

    Ok(AramLoadoutRecommendation {
        champion: request.champion,
        champion_name: request.champion_name.to_string(),
        starter,
        boots,
        core,
        situational,
        augments,
        threats,
        profile_source,
        profile_inferred,
        caveats,
        catalog_version: request.catalog.version.clone(),
        augment_catalog_version: request.augments.version.clone(),
        rules_version: LOADOUT_RULES_VERSION.to_string(),
        augment_rules_version: ARAM_RULES_VERSION.to_string(),
        augment_total: request.augments.augment_count,
        augment_curated: request.augments.curated_count,
        enemy_picks: request.enemy_picks,
        enemy_confidence: request.enemy.map(|enemy| enemy.confidence).unwrap_or(0.0),
    })
}

/// En ARAM no se compran los inicios de carril, jungla ni support; solo los
/// Guardianes. Los legendarios del catálogo se mantienen.
fn aram_item_allowed(entry: &ItemEntry) -> bool {
    entry.slot != ItemSlot::Starter || entry.id.starts_with("guardian_")
}

fn best_guardian(
    request: &AramLoadoutRequest<'_>,
    affinity: &Affinity,
    threats: &[ThreatSignal],
    profile_source: ProfileSource,
) -> Option<ItemSuggestion> {
    best_item_of(request, affinity, threats, profile_source, |entry| {
        entry.slot == ItemSlot::Starter && entry.id.starts_with("guardian_")
    })
}

fn best_boots(
    request: &AramLoadoutRequest<'_>,
    affinity: &Affinity,
    threats: &[ThreatSignal],
    profile_source: ProfileSource,
) -> Option<ItemSuggestion> {
    best_item_of(request, affinity, threats, profile_source, |entry| {
        entry.slot == ItemSlot::Boots
    })
}

fn best_item_of(
    request: &AramLoadoutRequest<'_>,
    affinity: &Affinity,
    threats: &[ThreatSignal],
    profile_source: ProfileSource,
    allowed: impl Fn(&ItemEntry) -> bool,
) -> Option<ItemSuggestion> {
    let mut best: Option<(f32, ItemSuggestion)> = None;
    for entry in &request.catalog.items {
        if !allowed(entry) || !damage_compatible(entry, affinity) {
            continue;
        }
        let Some(suggestion) = item_suggestion(entry, affinity, threats, profile_source, 0.0, true)
        else {
            continue;
        };
        if best
            .as_ref()
            .is_none_or(|(score, _)| suggestion.score > *score)
        {
            best = Some((suggestion.score, suggestion));
        }
    }
    best.map(|(_, suggestion)| suggestion)
}

fn recommend_augments(
    catalog: &AugmentCatalog,
    affinity: &Affinity,
    threats: &[ThreatSignal],
    profile_source: ProfileSource,
    params: &AramParams,
) -> Vec<AugmentSuggestion> {
    let mut suggestions: Vec<AugmentSuggestion> = catalog
        .augments
        .iter()
        .filter_map(|entry| {
            let function = entry.function.as_ref()?;
            let fit = weighted_affinity(&entry.fit, affinity);
            let (threat_score, matched) = counter_score(&entry.counters, threats);
            // Sin encaje ni amenaza no hay nada honesto que priorizar; la rareza
            // sola no convierte un aumento en una buena elección.
            if fit <= 0.02 && threat_score <= 0.02 {
                return None;
            }
            let score = clamp_unit(
                0.08 + 0.55 * fit + 0.27 * threat_score + 0.10 * entry.rarity.baseline(),
            );
            if score < params.min_augment_score {
                return None;
            }

            let mut reasons = vec![LoadoutReason {
                code: "function".to_string(),
                label: "Función".to_string(),
                detail: function.clone(),
            }];
            super::push_counter_reasons(&mut reasons, &matched);
            super::push_fit_reasons(&mut reasons, &entry.fit, affinity, profile_source);
            reasons.push(LoadoutReason {
                code: "rarity".to_string(),
                label: format!("Rareza {}", entry.rarity.label_es()),
                detail: match entry.rarity {
                    AugmentRarity::Silver => {
                        "Aumento de plata: el más común y el de menor impacto base.".to_string()
                    }
                    AugmentRarity::Gold => {
                        "Aumento de oro: impacto medio y menos frecuente que los de plata."
                            .to_string()
                    }
                    AugmentRarity::Prismatic => {
                        "Aumento prismático: el más raro y el de mayor impacto base.".to_string()
                    }
                },
            });

            Some(AugmentSuggestion {
                id: entry.id.clone(),
                name: entry.name.clone(),
                rarity: entry.rarity,
                tags: entry.tags.clone(),
                icon: entry.icon.clone(),
                function: function.clone(),
                notes: entry.notes.clone(),
                score,
                reasons,
            })
        })
        .collect();

    suggestions.sort_by(|left, right| {
        right
            .score
            .total_cmp(&left.score)
            .then_with(|| left.name.cmp(&right.name))
    });
    suggestions.truncate(params.augment_count);
    suggestions
}
