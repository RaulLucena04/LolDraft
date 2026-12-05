use super::*;
use crate::analysis::{analyze_team, AnalysisParams, PickedChampion};
use crate::profile::{
    ArchetypeRating, ChampionProfile, ProfileRole, ProfileSet, Provenance, TraitRating,
};
use crate::taxonomy::{ArchetypeId, TraitId, TAXONOMY_VERSION};
use loldraft_domain::{ChampionKey, Role, Side};

fn curated() -> Provenance {
    Provenance::Curated {
        editor: "test".into(),
        review: "test".into(),
    }
}

fn profile(
    key: u16,
    role: Role,
    archetypes: &[(ArchetypeId, f32)],
    traits: &[(TraitId, f32)],
) -> ChampionProfile {
    ChampionProfile {
        key: ChampionKey(key),
        slug: format!("synth{key}"),
        name: format!("SYNTH_{key}"),
        roles: vec![ProfileRole {
            role,
            proficiency: 1.0,
            confidence: 1.0,
            source: curated(),
        }],
        archetypes: archetypes
            .iter()
            .map(|(id, value)| {
                (
                    *id,
                    ArchetypeRating {
                        intensity: Some(*value),
                        confidence: 1.0,
                        source: curated(),
                    },
                )
            })
            .collect(),
        traits: traits
            .iter()
            .map(|(id, value)| {
                (
                    *id,
                    TraitRating {
                        value: Some(*value),
                        confidence: 1.0,
                        source: curated(),
                    },
                )
            })
            .collect(),
    }
}

fn profile_set(profiles: Vec<ChampionProfile>) -> ProfileSet {
    ProfileSet {
        id: "aram-synth".into(),
        version: "1".into(),
        taxonomy_version: TAXONOMY_VERSION.into(),
        patch: Some("16.23".into()),
        champions: profiles
            .into_iter()
            .map(|profile| (profile.key, profile))
            .collect(),
    }
}

fn mage() -> ChampionProfile {
    profile(
        103,
        Role::Mid,
        &[
            (ArchetypeId::Burst, 0.9),
            (ArchetypeId::Poke, 0.7),
            (ArchetypeId::Dps, 0.4),
        ],
        &[
            (TraitId::DamagePhysical, 0.05),
            (TraitId::DamageMagic, 0.95),
            (TraitId::DamageTrue, 0.0),
            (TraitId::Durability, 0.25),
            (TraitId::HardCc, 0.4),
            (TraitId::Mobility, 0.65),
        ],
    )
}

fn tank() -> ChampionProfile {
    profile(
        64,
        Role::Top,
        &[
            (ArchetypeId::Tank, 0.95),
            (ArchetypeId::Frontline, 0.9),
            (ArchetypeId::Engage, 0.6),
        ],
        &[
            (TraitId::DamagePhysical, 0.6),
            (TraitId::DamageMagic, 0.3),
            (TraitId::DamageTrue, 0.1),
            (TraitId::Durability, 0.95),
            (TraitId::HardCc, 0.75),
            (TraitId::Mobility, 0.35),
        ],
    )
}

fn enemy_tanks() -> crate::analysis::TeamAnalysis {
    let roles = [Role::Top, Role::Jungle, Role::Mid, Role::Adc, Role::Support];
    let profiles = roles
        .iter()
        .enumerate()
        .map(|(index, role)| {
            profile(
                20 + index as u16,
                *role,
                &[(ArchetypeId::Tank, 0.9), (ArchetypeId::Frontline, 0.9)],
                &[
                    (TraitId::DamagePhysical, 0.5),
                    (TraitId::DamageMagic, 0.5),
                    (TraitId::DamageTrue, 0.0),
                    (TraitId::Durability, 0.95),
                    (TraitId::HardCc, 0.6),
                    (TraitId::Mobility, 0.3),
                ],
            )
        })
        .collect();
    let set = profile_set(profiles);
    let picks: Vec<PickedChampion> = roles
        .iter()
        .enumerate()
        .map(|(index, role)| PickedChampion::new(ChampionKey(20 + index as u16), *role, 1.0))
        .collect();
    analyze_team(Side::Red, &picks, &set, &AnalysisParams::default()).unwrap()
}

fn recommend(
    champion: u16,
    name: &str,
    profile: Option<&ChampionProfile>,
    tags: &[String],
    enemy: Option<&crate::analysis::TeamAnalysis>,
) -> AramLoadoutRecommendation {
    let params = AramParams::default();
    recommend_aram_loadout(&AramLoadoutRequest {
        champion: ChampionKey(champion),
        champion_name: name,
        riot_tags: tags,
        profile,
        enemy,
        enemy_picks: if enemy.is_some() { 5 } else { 0 },
        catalog: super::super::item_catalog(),
        augments: aram_augment_catalog(),
        params: &params,
    })
    .unwrap()
}

#[test]
fn aram_build_catalog_only_references_known_items() {
    let catalog = super::super::item_catalog();
    for build in &aram_build_catalog().builds {
        for id in build.all_ids() {
            assert!(
                catalog.item(id).is_some(),
                "la build de {} referencia un objeto desconocido: {id}",
                build.name
            );
        }
    }
}

#[test]
fn nilah_follows_the_aram_build_and_not_her_riot_tags() {
    let recommendation = recommend(
        895,
        "Nilah",
        None,
        &["Fighter".to_string(), "Assassin".to_string()],
        None,
    );
    let build = aram_build_catalog()
        .build(ChampionKey(895))
        .expect("Nilah debe tener build de ARAM");
    let core: Vec<&str> = recommendation
        .core
        .iter()
        .map(|item| item.id.as_str())
        .collect();

    assert_eq!(recommendation.build_source, AramBuildSource::Metasrc);
    assert!(recommendation.custom_core);
    assert_eq!(
        recommendation.boots.as_ref().map(|item| item.id.as_str()),
        Some("berserkers_greaves")
    );
    assert_eq!(
        core,
        build.core.iter().map(String::as_str).collect::<Vec<_>>()
    );
    // El problema original: los tags Fighter/Assassin imponían objetos de
    // asesino aunque la build curada de Nilah sea de crítico.
    assert!(core.contains(&"collector"));
    assert!(core.contains(&"infinity_edge"));
    assert!(!core.contains(&"profane_hydra"));
    assert!(!core.contains(&"hubris"));
    assert!(!core.contains(&"stridebreaker"));
}

#[test]
fn curated_core_survives_tag_conflicts() {
    // Kai'Sa es tiradora (afinidad física en los tags Riot) pero su build de
    // ARAM: Caos es AP. La build curada debe conservarse entera: el filtro de
    // coherencia de daño solo se aplica a los candidatos situacionales.
    let recommendation = recommend(145, "Kai'Sa", None, &["Marksman".to_string()], None);
    let build = aram_build_catalog()
        .build(ChampionKey(145))
        .expect("Kai'Sa debe tener build de ARAM");
    let core: Vec<&str> = recommendation
        .core
        .iter()
        .map(|item| item.id.as_str())
        .collect();
    assert_eq!(
        core,
        build.core.iter().map(String::as_str).collect::<Vec<_>>()
    );
    assert!(core.contains(&"ludens_companion"));
    assert!(core.contains(&"rabadons_deathcap"));
}

#[test]
fn augment_catalog_is_complete_and_curated_counts_match() {
    let catalog = aram_augment_catalog();
    assert_eq!(catalog.augment_count, 188);
    assert_eq!(catalog.version, "16.23");
    assert_eq!(catalog.curated_count, 84);
    assert!(catalog
        .augments
        .iter()
        .filter(|augment| augment.function.is_none())
        .all(|augment| augment.fit.is_empty() && augment.counters.is_empty()));
}

#[test]
fn mage_starts_with_guardian_orb() {
    let own = mage();
    let recommendation = recommend(103, "SYNTH_MAGE", Some(&own), &[], None);
    assert_eq!(
        recommendation.starter.as_ref().map(|item| item.id.as_str()),
        Some("guardian_orb")
    );
}

#[test]
fn tank_starts_with_guardian_horn() {
    let own = tank();
    let recommendation = recommend(64, "SYNTH_TANK", Some(&own), &[], None);
    assert_eq!(
        recommendation.starter.as_ref().map(|item| item.id.as_str()),
        Some("guardian_horn")
    );
}

#[test]
fn no_lane_jungle_or_support_starter_is_offered() {
    let own = mage();
    let recommendation = recommend(103, "SYNTH_MAGE", Some(&own), &[], None);
    let forbidden = [
        "world_atlas",
        "mosstomper_seedling",
        "gustwalker_hatchling",
        "scorchclaw_pup",
        "dorans_blade",
        "dorans_ring",
        "dorans_shield",
    ];
    let ids: Vec<&str> = recommendation
        .starter
        .iter()
        .chain(recommendation.boots.iter())
        .chain(recommendation.core.iter())
        .chain(recommendation.situational.iter())
        .map(|item| item.id.as_str())
        .collect();
    for id in forbidden {
        assert!(!ids.contains(&id), "ARAM no debe recomendar {id}");
    }
}

#[test]
fn augment_suggestions_are_always_curated() {
    let own = mage();
    let recommendation = recommend(103, "SYNTH_MAGE", Some(&own), &[], None);
    assert!(!recommendation.augments.is_empty());
    for augment in &recommendation.augments {
        assert!(
            !augment.function.trim().is_empty(),
            "{} no tiene función",
            augment.id
        );
        assert!(
            augment
                .reasons
                .iter()
                .any(|reason| reason.code == "function"),
            "{} no explica su función",
            augment.id
        );
    }
}

#[test]
fn tank_threat_promotes_armor_penetration_augment() {
    let own = mage();
    let enemy = enemy_tanks();
    let recommendation = recommend(103, "SYNTH_MAGE", Some(&own), &[], Some(&enemy));
    let threat = recommendation
        .augments
        .iter()
        .find(|augment| augment.id == "ARAM_ThreadtheNeedle")
        .expect("la penetración de armadura debe aparecer contra tanques");
    assert!(threat
        .reasons
        .iter()
        .any(|reason| reason.code == "threat:tanks"));
}

#[test]
fn augment_list_is_not_presented_as_a_drop_probability() {
    let own = mage();
    let recommendation = recommend(103, "SYNTH_MAGE", Some(&own), &[], None);
    assert!(recommendation
        .caveats
        .iter()
        .any(|caveat| caveat.contains("probabilidad de que el aumento te salga")));
}
