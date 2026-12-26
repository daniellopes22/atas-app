//! Núcleo de mesa do Atas app (Tauri 2).
//!
//! Fase 1 da migração (docs/MIGRACAO-TAURI.md): janela, comandos de
//! diagnóstico e ponte com a interface. As fases seguintes migram busca,
//! índice SQLite, planilha local e login opcional para comandos locais.

use serde::Serialize;

/// Estado das fontes e da base local, para a tela de diagnóstico simples.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostico {
    pub versao: &'static str,
    pub plataforma: &'static str,
    pub base_local_pronta: bool,
}

/// Diagnóstico básico do aplicativo de mesa.
#[tauri::command]
fn diagnostico() -> Diagnostico {
    Diagnostico {
        versao: env!("CARGO_PKG_VERSION"),
        plataforma: std::env::consts::OS,
        base_local_pronta: false,
    }
}

/// Ponto de entrada do aplicativo de mesa.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![diagnostico])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Atas app");
}
