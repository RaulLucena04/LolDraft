//! ARAM: Caos (Mayhem): objetos adaptados y aumentos priorizados.
//!
//! En este modo las runas están desactivadas y los objetos de inicio son los
//! Guardianes. El núcleo y las botas salen de la build de ARAM: Caos del
//! campeón (METAsrc) en su orden de compra; los situacionales reutilizan el
//! encaje funcional del motor (perfil del campeón, tags Riot y amenazas del
//! rival). Se añade una lista de aumentos ordenada por encaje.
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

/// Versión del esquema del catálogo de builds de ARAM: Caos.
pub const ARAM_BUILD_SCHEMA: &str = "1";

/// Build de ARAM: Caos de un campeón concreto. El orden de `core` es el orden
/// de compra publicado por la fuente.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AramBuildEntry {
    pub champion: u16,
    pub name: String,
    /// URL de la ficha de la que salen los objetos.
    pub source: String,
    #[serde(default)]
    pub boots: Vec<String>,
    pub core: Vec<String>,
    #[serde(default)]
    pub situational: Vec<String>,
}

impl AramBuildEntry {
    fn all_ids(&self) -> impl Iterator<Item = &String> {
        self.boots
            .iter()
            .chain(self.core.iter())
            .chain(self.situational.iter())
    }
}

/// Catálogo de builds de ARAM: Caos incluido en el binario.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AramBuildCatalog {
    pub schema: String,
    pub version: String,
    pub source: String,
    pub source_url: String,
    pub fetched_at: String,
    pub build_count: usize,
    pub builds: Vec<AramBuildEntry>,
}

impl AramBuildCatalog {
    pub fn seed() -> Result<Self, super::ItemError> {
        let catalog: Self = serde_json::from_str(include_str!("../../data/aram-builds-v1.json"))?;
        catalog.validate()?;
        Ok(catalog)
    }

    pub fn validate(&self) -> Result<(), super::ItemError> {
        if self.schema != ARAM_BUILD_SCHEMA {
            return Err(super::ItemError::UnsupportedSchema {
                found: self.schema.clone(),
                expected: ARAM_BUILD_SCHEMA,
            });
        }
        for (field, value) in [
            ("version", self.version.as_str()),
            ("source", self.source.as_str()),
            ("sourceUrl", self.source_url.as_str()),
            ("fetchedAt", self.fetched_at.as_str()),
        ] {
            if value.trim().is_empty() {
                return Err(super::ItemError::EmptyText {
                    section: "builds de ARAM",
                    id: "catálogo".to_string(),
                    field,
                });
            }
        }
        if self.builds.is_empty() {
            return Err(super::ItemError::InvalidParams(
                "el catálogo de builds de ARAM está vacío",
            ));
        }
        if self.build_count != self.builds.len() {
            return Err(super::ItemError::InvalidParams(
                "buildCount no coincide con el número de builds",
            ));
        }
        let mut champions = HashSet::with_capacity(self.builds.len());
        for build in &self.builds {
            if build.champion == 0 {
                return Err(super::ItemError::InvalidParams(
                    "una build de ARAM tiene un campeón vacío",
                ));
            }
            if !champions.insert(build.champion) {
                return Err(super::ItemError::DuplicateId {
                    section: "build de ARAM",
                    id: build.champion.to_string(),
                });
            }
            super::require_text("build de ARAM", &build.champion.to_string(), &build.name)?;
            super::require_text("build de ARAM", &build.champion.to_string(), &build.source)?;
            if build.core.is_empty() {
                return Err(super::ItemError::InvalidParams(
                    "una build de ARAM no puede quedarse sin núcleo",
                ));
            }
            for id in build.all_ids() {
                super::require_text("build de ARAM", &build.champion.to_string(), id)?;
            }
        }
        Ok(())
    }

    pub fn build(&self, champion: ChampionKey) -> Option<&AramBuildEntry> {
        self.builds
            .iter()
            .find(|build| build.champion == champion.0)
    }
}

/// Catálogo de builds de ARAM incluido en el binario.
pub fn aram_build_catalog() -> &'static AramBuildCatalog {
    static CATALOG: OnceLock<AramBuildCatalog> = OnceLock::new();
    CATALOG.get_or_init(|| {
        AramBuildCatalog::seed().expect("el catálogo de builds de ARAM debe ser válido")
    })
}

/// De dónde sale la base de la build de ARAM.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AramBuildSource {
    /// Build específica de ARAM: Caos publicada por METAsrc.
    Metasrc,
    /// Plantilla curada de SoloQ usada como respaldo.
    Template,
    /// Reglas por función, sin build curada.
    Rules,
}

impl AramBuildSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Metasrc => "metasrc",
            Self::Template => "template",
            Self::Rules => "rules",
        }
    }

    pub fn label_es(self) -> &'static str {
        match self {
            Self::Metasrc => "build de ARAM: Caos",
            Self::Template => "plantilla curada",
            Self::Rules => "reglas por función",
        }
    }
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
    /// Nombre de la build aplicada (METAsrc o plantilla curada).
    pub build_name: Option<String>,
    pub build_source: AramBuildSource,
    /// URL de la ficha de METAsrc cuando la build viene de ahí.
    pub build_source_url: Option<String>,
    /// `true` si el núcleo sale de una build concreta del campeón.
    pub custom_core: bool,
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

    // La base de la build, por orden de prioridad: build específica de
    // ARAM: Caos (METAsrc), plantilla curada del campeón o reglas por función.
    let champion_build = request.catalog.champion_build(request.champion);
    let template = champion_build.and_then(|build| request.catalog.template(&build.template));
    let aram_build = aram_build_catalog().build(request.champion);

    let build_name: Option<String>;
    let build_source: AramBuildSource;
    let build_source_url: Option<String>;
    let core_ids: &[String];
    let boots_ids: &[String];
    let situational_ids: &[String];

    if let Some(build) = aram_build {
        build_name = Some(format!("METAsrc · {}", aram_build_catalog().version));
        build_source = AramBuildSource::Metasrc;
        build_source_url = Some(build.source.clone());
        core_ids = &build.core;
        boots_ids = &build.boots;
        situational_ids = &build.situational;
    } else if let Some(template) = template {
        build_name = Some(template.name.clone());
        build_source = AramBuildSource::Template;
        build_source_url = None;
        core_ids = champion_build
            .map(|build| build.core.as_slice())
            .filter(|ids| !ids.is_empty())
            .unwrap_or(template.core.as_slice());
        boots_ids = &template.boots;
        situational_ids = &template.situational;
    } else {
        build_name = None;
        build_source = AramBuildSource::Rules;
        build_source_url = None;
        core_ids = &[];
        boots_ids = &[];
        situational_ids = &[];
    }

    let starter = best_guardian(request, &affinity, &threats, profile_source);
    let boots = best_aram_ordered(boots_ids, request, &affinity, &threats, profile_source)
        .or_else(|| best_boots(request, &affinity, &threats, profile_source));

    // Núcleo curado, en su orden de compra. Si la fuente no llega a tres
    // objetos, se completa con los de mejor encaje.
    let mut core = items_for_aram_ids(core_ids, request, &affinity, &threats, profile_source, true);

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
        if core.iter().any(|item| item.id == suggestion.id) {
            continue;
        }
        if super::item_fit(entry, &affinity) >= 0.15 {
            identity.push(suggestion);
        } else {
            extras.push(suggestion);
        }
    }
    sort_items(&mut identity);
    sort_items(&mut extras);
    let missing = request.params.core_count.saturating_sub(core.len());
    if missing > 0 {
        let take = identity.len().min(missing);
        let fillers: Vec<ItemSuggestion> = identity.drain(..take).collect();
        core.extend(fillers);
    }

    let mut rest = identity;
    rest.extend(extras);
    let mut pool = items_for_aram_ids(
        situational_ids,
        request,
        &affinity,
        &threats,
        profile_source,
        false,
    );
    pool.extend(rest);
    pool.retain(|item| {
        !core.iter().any(|core_item| core_item.id == item.id)
            && boots.as_ref().is_none_or(|boot| boot.id != item.id)
    });
    sort_items(&mut pool);
    pool.dedup_by(|left, right| left.id == right.id);
    let situational = pool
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
    match build_source {
        AramBuildSource::Metasrc => {
            caveats.push(format!(
                "Núcleo y botas: build de ARAM: Caos de METAsrc (parche {}). Los situacionales se adaptan al rival.",
                aram_build_catalog().version
            ));
        }
        AramBuildSource::Template => {
            caveats.push(format!(
                "No hay build específica de ARAM para {}; se usa su plantilla curada ({}) como base.",
                request.champion_name,
                build_name.as_deref().unwrap_or("sin nombre")
            ));
        }
        AramBuildSource::Rules => {
            caveats.push(
                "No hay build curada para este campeón: el núcleo se deriva por función."
                    .to_string(),
            );
        }
    }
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
        build_name,
        build_source,
        build_source_url,
        custom_core: aram_build.is_some()
            || champion_build.is_some_and(|build| !build.core.is_empty()),
    })
}

/// En ARAM no se compran los inicios de carril, jungla ni support; solo los
/// Guardianes. Los legendarios del catálogo se mantienen.
fn aram_item_allowed(entry: &ItemEntry) -> bool {
    entry.slot != ItemSlot::Starter || entry.id.starts_with("guardian_")
}

/// Recoge los objetos de una lista curada, conservando su orden y sin romper
/// la coherencia de daño.
fn items_for_aram_ids(
    ids: &[String],
    request: &AramLoadoutRequest<'_>,
    affinity: &Affinity,
    threats: &[ThreatSignal],
    profile_source: ProfileSource,
    curated_pick: bool,
) -> Vec<ItemSuggestion> {
    let mut seen = HashSet::new();
    ids.iter()
        .filter_map(|id| {
            let entry = request.catalog.item(id)?;
            if !aram_item_allowed(entry) {
                return None;
            }
            // Una build curada manda: no se descarta un objeto por chocar con
            // los tags Riot. Las builds de ARAM: Caos incluyen variantes
            // legítimas fuera de la etiqueta principal (AP Kai'Sa, AP Shaco).
            if !curated_pick && !damage_compatible(entry, affinity) {
                return None;
            }
            item_suggestion(entry, affinity, threats, profile_source, 0.0, curated_pick)
        })
        .filter(|item| seen.insert(item.id.clone()))
        .collect()
}

/// Elige la primera bota legal de una lista ordenada por la fuente. En ARAM
/// las listas de botas ya vienen priorizadas: no se reordenan por encaje.
fn best_aram_ordered(
    ids: &[String],
    request: &AramLoadoutRequest<'_>,
    affinity: &Affinity,
    threats: &[ThreatSignal],
    profile_source: ProfileSource,
) -> Option<ItemSuggestion> {
    for id in ids {
        let Some(entry) = request.catalog.item(id) else {
            continue;
        };
        if !aram_item_allowed(entry) || !damage_compatible(entry, affinity) {
            continue;
        }
        if let Some(suggestion) =
            item_suggestion(entry, affinity, threats, profile_source, 0.0, true)
        {
            return Some(suggestion);
        }
    }
    None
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
