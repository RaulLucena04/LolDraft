mod commands;
mod dto;
mod error;
mod state;
mod updates;

use loldraft_data::Database;
use state::AppState;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|error| format!("No se pudo resolver el directorio de datos: {error}"))?;
            std::fs::create_dir_all(&data_dir).map_err(|error| {
                format!(
                    "No se pudo crear el directorio de datos {}: {error}",
                    data_dir.display()
                )
            })?;

            let db_path = data_dir.join("loldraft.sqlite3");
            let db = Database::open(&db_path).map_err(|error| {
                format!(
                    "No se pudo abrir la base de datos {}: {error}",
                    db_path.display()
                )
            })?;

            let state = AppState::new(db, &data_dir).map_err(|error| error.message)?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_bootstrap,
            commands::champions_list,
            commands::data_status,
            commands::data_sync_ddragon,
            commands::champion_portrait,
            commands::profiles_list,
            commands::profiles_import_pilot,
            commands::profiles_import_proposal,
            commands::profiles_import_set,
            commands::profiles_activate,
            commands::stats_list,
            commands::stats_import_json,
            commands::stats_import_csv,
            commands::stats_activate,
            commands::stats_delete,
            commands::builds_list,
            commands::builds_import_json,
            commands::builds_activate,
            commands::builds_delete,
            commands::builds_for,
            commands::loadout_recommend,
            commands::aram_recommend,
            commands::aram_live,
            commands::analysis_current,
            commands::recommendations_current,
            commands::soloq_recommend,
            commands::lcu_champ_select,
            commands::profile_champion,
            commands::draft_new,
            commands::draft_action,
            commands::draft_undo,
            commands::draft_redo,
            commands::draft_set_role,
            commands::draft_list,
            commands::draft_load,
            commands::draft_delete,
            commands::settings_get,
            commands::settings_update,
            commands::update_check,
            commands::update_install,
            commands::open_external,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LolDraft");
}
