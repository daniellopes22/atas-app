//! Núcleo de mesa do Atas app (Tauri 2).
//!
//! Fases 3-4 da migração (docs/MIGRACAO-TAURI.md): comandos locais.
//! - Fase 4: planilha local com diálogo nativo, leitura e escrita direta
//!   no caminho indicado, cópia de segurança e escrita atômica.
//! - `diagnostico`: versão, plataforma e presença do índice local.
//! - `buscar_local`: busca no índice SQLite FTS5 da fase 2 (mesmo arquivo
//!   e formato: tabelas `meta`, `itens`, `itens_fts`), com sinônimos.
//! - `configuracao_local`: leitura da configuração local (JSON opcional).
//! - Saldo/adesões, preço praticado, unidades, objeto e regularidade são
//!   chamadas HTTPS às APIs oficiais: nesta fase são comandos tipados que
//!   declaram não estar implementados no núcleo local (esqueleto), sem
//!   inventar resultado. A interface continua usando as rotas atuais fora
//!   do aplicativo de mesa.
//!
//! ATENÇÃO: este código não foi compilado no ambiente de desenvolvimento
//! atual (sem toolchain Rust); a validação depende do workflow de build
//! ou de máquina com Rust/Tauri.

use std::path::PathBuf;

use rusqlite::{params_from_iter, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use tauri::Manager;

/// Caminho do índice SQLite local dentro dos dados do aplicativo.
fn caminho_indice(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Não foi possível localizar a pasta de dados do aplicativo.".to_string())?;
    Ok(dir.join("sqlite-index").join("atas-itens.sqlite"))
}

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
fn diagnostico(app: tauri::AppHandle) -> Diagnostico {
    Diagnostico {
        versao: env!("CARGO_PKG_VERSION"),
        plataforma: std::env::consts::OS,
        base_local_pronta: caminho_indice(&app).map(|c| c.exists()).unwrap_or(false),
    }
}

/// Configuração local opcional (`config.json` nos dados do aplicativo).
#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ConfiguracaoLocal {
    /// Chave da API do Portal da Transparência, se o usuário configurou.
    pub portal_transparencia_api_key: Option<String>,
}

/// Lê a configuração local; arquivo ausente devolve configuração vazia.
#[tauri::command]
fn configuracao_local(app: tauri::AppHandle) -> Result<ConfiguracaoLocal, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Não foi possível localizar a pasta de dados do aplicativo.".to_string())?;
    let caminho = dir.join("config.json");
    if !caminho.exists() {
        return Ok(ConfiguracaoLocal::default());
    }
    let texto = std::fs::read_to_string(&caminho)
        .map_err(|_| "Não foi possível ler a configuração local.".to_string())?;
    serde_json::from_str(&texto)
        .map_err(|_| "A configuração local está inválida. Confira o arquivo config.json.".to_string())
}

/// Filtros da busca local (mesmos nomes da interface).
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FiltrosBuscaLocal {
    pub palavra_chave: Option<String>,
    pub codigo_catmat: Option<String>,
    pub codigo_pdm: Option<String>,
    pub codigo_unidade_gerenciadora_filtro: Option<String>,
    pub ni_fornecedor: Option<String>,
    pub tipo_item: Option<String>,
    pub numero_compra: Option<String>,
    pub data_vigencia_final_min: Option<String>,
    pub data_vigencia_final_max: Option<String>,
    pub pagina: Option<u32>,
    pub tamanho_pagina: Option<u32>,
    /// Data de referência (AAAA-MM-DD) informada pela interface.
    pub hoje: String,
}

/// Resultado da busca local, no mesmo formato da rota web.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoBuscaLocal {
    pub items: Vec<serde_json::Value>,
    pub total_registros: i64,
    pub total_paginas: u32,
    pub paginas_navegaveis: u32,
    pub paginas_restantes: u32,
    pub pagina: u32,
    pub esfera_nao_confirmada: u32,
    pub fonte: &'static str,
    pub fonte_detalhe: &'static str,
    pub sinonimos_aplicados: Vec<String>,
    pub reference_date: String,
}

/// Remove acentos e baixa a caixa, como `normalizarTexto` da fase 2.
fn normalizar(texto: &str) -> String {
    texto
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            'ñ' | 'Ñ' => 'n',
            outro => outro.to_ascii_lowercase(),
        })
        .collect()
}

/// Sinônimos do domínio (mesma tabela de `src/lib/sqliteIndex.ts`).
fn sinonimos(termo: &str) -> &'static [&'static str] {
    match termo {
        "computador" | "pc" => &["microcomputador"],
        "laptop" => &["notebook"],
        "impressora" => &["multifuncional"],
        "toner" => &["cartucho"],
        "cadeira" => &["poltrona"],
        "ar" => &["condicionado"],
        "veiculo" => &["automovel"],
        "carro" => &["automovel", "veiculo"],
        _ => &[],
    }
}

/// Busca no índice SQLite local (FTS5) com filtros estruturados.
#[tauri::command]
fn buscar_local(app: tauri::AppHandle, filtros: FiltrosBuscaLocal) -> Result<ResultadoBuscaLocal, String> {
    let caminho = caminho_indice(&app)?;
    if !caminho.exists() {
        return Err(
            "A base local ainda não foi preparada neste computador. Conecte-se à internet para baixar a base oficial ou pesquise pela API."
                .to_string(),
        );
    }
    let db = Connection::open_with_flags(&caminho, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| "Não foi possível abrir a base local. Tente preparar a base novamente.".to_string())?;

    let hoje = filtros.hoje.clone();
    let mut condicoes: Vec<String> = vec![
        "(i.vigencia_final = '' OR i.vigencia_final >= ?)".into(),
        "(i.vigencia_inicial = '' OR i.vigencia_inicial <= ?)".into(),
    ];
    let mut valores: Vec<String> = vec![hoje.clone(), hoje.clone()];
    let mut filtro = |coluna: &str, valor: &Option<String>, condicoes: &mut Vec<String>, valores: &mut Vec<String>| {
        if let Some(v) = valor.as_ref().filter(|v| !v.trim().is_empty()) {
            condicoes.push(format!("i.{coluna} = ?"));
            valores.push(v.trim().to_string());
        }
    };
    filtro("codigo_catmat", &filtros.codigo_catmat, &mut condicoes, &mut valores);
    filtro("codigo_pdm", &filtros.codigo_pdm, &mut condicoes, &mut valores);
    filtro("uasg", &filtros.codigo_unidade_gerenciadora_filtro, &mut condicoes, &mut valores);
    filtro("ni_fornecedor", &filtros.ni_fornecedor, &mut condicoes, &mut valores);
    filtro("tipo_item", &filtros.tipo_item, &mut condicoes, &mut valores);
    filtro("numero_compra", &filtros.numero_compra, &mut condicoes, &mut valores);
    if let Some(v) = filtros.data_vigencia_final_min.as_ref().filter(|v| !v.is_empty()) {
        condicoes.push("i.vigencia_final >= ?".into());
        valores.push(v.clone());
    }
    if let Some(v) = filtros.data_vigencia_final_max.as_ref().filter(|v| !v.is_empty()) {
        condicoes.push("i.vigencia_final <= ?".into());
        valores.push(v.clone());
    }

    let termos: Vec<String> = normalizar(filtros.palavra_chave.as_deref().unwrap_or(""))
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_string())
        .collect();
    let mut sinonimos_aplicados: Vec<String> = Vec::new();
    let grupos: Vec<Vec<String>> = termos
        .iter()
        .map(|termo| {
            let mut grupo = vec![termo.clone()];
            for sinonimo in sinonimos(termo) {
                if *sinonimo != termo.as_str() {
                    sinonimos_aplicados.push(format!("{termo} → {sinonimo}"));
                    grupo.push(sinonimo.to_string());
                }
            }
            grupo
        })
        .collect();
    sinonimos_aplicados.sort();
    sinonimos_aplicados.dedup();

    const TETO: u32 = 5000;
    let pagina = filtros.pagina.unwrap_or(1).max(1);
    let tamanho = filtros.tamanho_pagina.unwrap_or(20).clamp(1, 500);
    let inicio = (pagina - 1) * tamanho;

    let (sql, mut parametros) = if grupos.is_empty() {
        (
            format!(
                "SELECT i.item_json, COUNT(*) OVER () FROM itens i WHERE {} ORDER BY i.vigencia_final LIMIT ? OFFSET ?",
                condicoes.join(" AND ")
            ),
            valores.clone(),
        )
    } else {
        let match_expr = grupos
            .iter()
            .map(|grupo| {
                let partes: Vec<String> = grupo.iter().map(|t| format!("\"{t}\"*")).collect();
                format!("({})", partes.join(" OR "))
            })
            .collect::<Vec<_>>()
            .join(" AND ");
        let mut params = vec![match_expr];
        params.extend(valores.iter().cloned());
        (
            format!(
                "SELECT i.item_json, COUNT(*) OVER () FROM itens_fts JOIN itens i ON i.id = itens_fts.rowid WHERE itens_fts MATCH ? AND {} ORDER BY itens_fts.rank, i.vigencia_final LIMIT ? OFFSET ?",
                condicoes.join(" AND ")
            ),
            params,
        )
    };
    parametros.push(TETO.min(inicio + tamanho).to_string());
    parametros.push(inicio.to_string());

    let mut stmt = db
        .prepare(&sql)
        .map_err(|_| "A base local está em formato inesperado. Prepare a base novamente.".to_string())?;
    let linhas = stmt
        .query_map(params_from_iter(parametros.iter()), |linha| {
            Ok((linha.get::<_, String>(0)?, linha.get::<_, i64>(1)?))
        })
        .map_err(|_| "Não foi possível pesquisar na base local.".to_string())?;
    let mut items = Vec::new();
    let mut total: i64 = 0;
    for linha in linhas {
        let (json, total_linha) = linha.map_err(|_| "Não foi possível ler um item da base local.".to_string())?;
        total = total_linha;
        if let Ok(valor) = serde_json::from_str::<serde_json::Value>(&json) {
            items.push(valor);
        }
    }
    let navegavel = total.min(TETO as i64).max(0) as u32;
    let total_paginas = ((navegavel + tamanho - 1) / tamanho).max(1);
    Ok(ResultadoBuscaLocal {
        items,
        total_registros: total,
        total_paginas,
        paginas_navegaveis: total_paginas,
        paginas_restantes: total_paginas.saturating_sub(pagina),
        pagina,
        esfera_nao_confirmada: 0,
        fonte: "base-csv",
        fonte_detalhe: "indice-sqlite",
        sinonimos_aplicados,
        reference_date: hoje,
    })
}

/// Esqueleto tipado: consulta HTTPS ainda não migrada para o núcleo local.
fn nao_migrado(o_que: &str) -> String {
    format!("{o_que} ainda não foi migrado para o aplicativo de mesa. Use a versão web/portátil para esta consulta.")
}

/// Saldo e adesões (esqueleto da fase 3; implementação HTTPS é fase seguinte).
#[tauri::command]
fn consultar_saldo_adesoes(_item_id: String) -> Result<serde_json::Value, String> {
    Err(nao_migrado("A consulta de saldo e adesões"))
}

/// Preço praticado (esqueleto da fase 3).
#[tauri::command]
fn consultar_preco_praticado(_codigo_item: String) -> Result<serde_json::Value, String> {
    Err(nao_migrado("A consulta de preço praticado"))
}

/// Unidades participantes (esqueleto da fase 3).
#[tauri::command]
fn consultar_unidades_item(_item_id: String) -> Result<serde_json::Value, String> {
    Err(nao_migrado("A consulta de unidades participantes"))
}

/// Objeto e documentos da ata (esqueleto da fase 3).
#[tauri::command]
fn consultar_objeto_ata(_ata_id: String) -> Result<serde_json::Value, String> {
    Err(nao_migrado("A consulta do objeto da ata"))
}

/// Regularidade do fornecedor (esqueleto da fase 3).
#[tauri::command]
fn consultar_regularidade(_cnpj: String) -> Result<serde_json::Value, String> {
    Err(nao_migrado("A consulta de regularidade do fornecedor"))
}


/// Resultado da gravação de planilha local.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GravacaoPlanilha {
    pub caminho: String,
    pub backup: Option<String>,
}

fn extensao_planilha(caminho: &std::path::Path) -> Result<String, String> {
    let ext = caminho
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if ext == "xlsx" || ext == "ods" {
        Ok(ext)
    } else {
        Err("Escolha uma planilha Excel (.xlsx) ou LibreOffice (.ods).".to_string())
    }
}

fn erro_arquivo(acao: &str, erro: &std::io::Error) -> String {
    match erro.kind() {
        std::io::ErrorKind::PermissionDenied => format!(
            "Não foi possível {acao}: o arquivo pode estar aberto no Excel/LibreOffice ou sem permissão de escrita. Feche a planilha e tente de novo; nada foi alterado."
        ),
        std::io::ErrorKind::NotFound => format!(
            "Não foi possível {acao}: o arquivo ou a pasta não foi encontrado. Confira o caminho e tente de novo."
        ),
        _ => format!("Não foi possível {acao}. Nada foi alterado; tente de novo ou escolha outra pasta."),
    }
}

/// Diálogo nativo para abrir uma planilha existente (.xlsx/.ods).
#[tauri::command]
async fn escolher_planilha_abrir(app: tauri::AppHandle) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog()
        .file()
        .add_filter("Planilha", &["xlsx", "ods"])
        .blocking_pick_file()
        .and_then(|c| c.into_path().ok())
        .map(|c| c.to_string_lossy().to_string())
}

/// Diálogo nativo para salvar a planilha no caminho indicado pelo usuário.
#[tauri::command]
async fn escolher_planilha_salvar(app: tauri::AppHandle, nome_sugerido: String) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog()
        .file()
        .add_filter("Planilha", &["xlsx", "ods"])
        .set_file_name(&nome_sugerido)
        .blocking_save_file()
        .and_then(|c| c.into_path().ok())
        .map(|c| c.to_string_lossy().to_string())
}

/// Lê a planilha indicada (base64), com limite de 20 MB.
#[tauri::command]
fn ler_planilha_local(caminho: String) -> Result<String, String> {
    use base64::Engine;
    let path = std::path::Path::new(&caminho);
    extensao_planilha(path)?;
    let meta = std::fs::metadata(path).map_err(|e| erro_arquivo("abrir a planilha", &e))?;
    if meta.len() > 20 * 1024 * 1024 {
        return Err("Escolha uma planilha de até 20 MB.".to_string());
    }
    let bytes = std::fs::read(path).map_err(|e| erro_arquivo("abrir a planilha", &e))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Grava a planilha direto no caminho indicado: cópia de segurança do
/// arquivo existente, escrita em temporário na mesma pasta e renomeação
/// (atômica no mesmo volume), para não corromper o original.
#[tauri::command]
fn gravar_planilha_local(
    caminho: String,
    conteudo_base64: String,
    criar_backup: bool,
) -> Result<GravacaoPlanilha, String> {
    use base64::Engine;
    use std::io::Write;
    let path = std::path::Path::new(&caminho);
    extensao_planilha(path)?;
    let pasta = path
        .parent()
        .ok_or_else(|| "Escolha uma pasta válida para salvar a planilha.".to_string())?;
    if !pasta.is_dir() {
        return Err("A pasta indicada não existe. Escolha outra pasta e tente de novo.".to_string());
    }
    // Arquivo de trava do Excel (~$nome.xlsx): planilha provavelmente aberta.
    if let Some(nome) = path.file_name().and_then(|n| n.to_str()) {
        if pasta.join(format!("~${nome}")).exists() {
            return Err("A planilha parece estar aberta no Excel. Feche o arquivo e tente de novo; nada foi alterado.".to_string());
        }
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(conteudo_base64.as_bytes())
        .map_err(|_| "O conteúdo da planilha chegou inválido. Nada foi alterado; tente de novo.".to_string())?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("A planilha gerada passou de 20 MB e não foi gravada.".to_string());
    }
    let mut backup = None;
    if path.exists() {
        // Testa escrita sem truncar: detecta bloqueio/permissão antes de mexer.
        std::fs::OpenOptions::new()
            .write(true)
            .open(path)
            .map_err(|e| erro_arquivo("gravar a planilha", &e))?;
        if criar_backup {
            let carimbo = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let destino = pasta.join(format!(
                "{}.bak-{carimbo}",
                path.file_name().unwrap_or_default().to_string_lossy()
            ));
            std::fs::copy(path, &destino).map_err(|e| erro_arquivo("criar a cópia de segurança", &e))?;
            backup = Some(destino.to_string_lossy().to_string());
        }
    }
    let temporario = pasta.join(format!(".atas-app-{}.tmp", std::process::id()));
    let gravar = (|| -> Result<(), String> {
        let mut arquivo = std::fs::File::create(&temporario)
            .map_err(|e| erro_arquivo("gravar a planilha", &e))?;
        arquivo
            .write_all(&bytes)
            .and_then(|_| arquivo.sync_all())
            .map_err(|e| erro_arquivo("gravar a planilha", &e))?;
        drop(arquivo);
        // No Windows, renomear sobre arquivo existente falha: remove antes
        // (a cópia de segurança já foi criada quando pedida).
        #[cfg(windows)]
        if path.exists() {
            std::fs::remove_file(path).map_err(|e| erro_arquivo("gravar a planilha", &e))?;
        }
        std::fs::rename(&temporario, path).map_err(|e| erro_arquivo("gravar a planilha", &e))
    })();
    if gravar.is_err() {
        let _ = std::fs::remove_file(&temporario);
    }
    gravar?;
    Ok(GravacaoPlanilha {
        caminho: caminho.clone(),
        backup,
    })
}

/// Ponto de entrada do aplicativo de mesa.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            diagnostico,
            configuracao_local,
            buscar_local,
            consultar_saldo_adesoes,
            consultar_preco_praticado,
            consultar_unidades_item,
            consultar_objeto_ata,
            consultar_regularidade,
            escolher_planilha_abrir,
            escolher_planilha_salvar,
            ler_planilha_local,
            gravar_planilha_local
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Atas app");
}
