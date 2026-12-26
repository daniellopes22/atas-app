/**
 * @module lib/sqliteIndex
 * Índice local SQLite (FTS5) da base oficial semanal, via node:sqlite
 * embutido no Node — sem dependência nativa de terceiros, arquivo único
 * no cache do app, mesmo desenho no Windows e no Linux. A varredura CSV
 * continua como reserva declarada se o índice falhar.
 */
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { ARPItem, SearchFilters } from '@/types';
import { appCacheRoot } from './persistentCache';
import { buscarNaBaseCsv, garantirArquivoBaseCsv, linhaCsvParaItem, linhasDoZipBaseCsv, parseCsvLine } from './csvBase';

/** Sinônimos do domínio: termo do agente -> termos das descrições oficiais. */
export const SINONIMOS: Record<string, string[]> = {
  computador: ['microcomputador'],
  pc: ['microcomputador'],
  laptop: ['notebook'],
  impressora: ['impressora', 'multifuncional'],
  toner: ['toner', 'cartucho'],
  papel: ['papel'],
  cadeira: ['cadeira', 'poltrona'],
  mesa: ['mesa'],
  ar: ['condicionado'],
  veiculo: ['veiculo', 'automovel'],
  carro: ['automovel', 'veiculo'],
};

interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Array<Record<string, unknown>>;
  };
  close(): void;
}

function abrirBanco(caminho: string): SqliteDb {
  const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  if (!getBuiltin) throw new Error('node:sqlite indisponível neste Node (requer Node 22.5+).');
  const { DatabaseSync } = getBuiltin.call(process, 'node:sqlite') as { DatabaseSync: new (path: string) => SqliteDb };
  return new DatabaseSync(caminho);
}

export function normalizarTexto(valor: string): string {
  return valor.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Expande cada termo com sinônimos, sem esconder o termo original. */
export function expandirTermos(palavraChave: string): { grupos: string[][]; sinonimosAplicados: string[] } {
  const termos = normalizarTexto(palavraChave).split(/[^a-z0-9]+/).filter(Boolean);
  const aplicados: string[] = [];
  const grupos = termos.map(termo => {
    const sinonimos = SINONIMOS[termo] ?? [];
    for (const sinonimo of sinonimos) if (sinonimo !== termo) aplicados.push(`${termo} → ${sinonimo}`);
    return [...new Set([termo, ...sinonimos])];
  });
  return { grupos, sinonimosAplicados: [...new Set(aplicados)] };
}

function textoIndexavel(item: ARPItem): string {
  const base = normalizarTexto([
    item.descricaoItem, item.nomePdm, item.marcaModelo, item.orgaoNome,
    item.nomeRazaoSocialFornecedor, item.numeroAta, item.numeroControlePncpAta,
  ].filter(Boolean).join(' '));
  // Variantes de especificação: "16 gb" também casa "16gb" e vice-versa.
  const compactas = base.replace(/(\d)\s+([a-z])/g, '$1$2');
  return `${base} ${compactas}`;
}

const SCHEMA = `
CREATE TABLE meta (chave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE itens (
  id INTEGER PRIMARY KEY,
  item_json TEXT NOT NULL,
  codigo_catmat TEXT, codigo_pdm TEXT, uasg TEXT, ni_fornecedor TEXT,
  tipo_item TEXT, numero_compra TEXT,
  vigencia_inicial TEXT, vigencia_final TEXT, aceita_adesao INTEGER
);
CREATE VIRTUAL TABLE itens_fts USING fts5(texto, content='');
CREATE INDEX idx_itens_catmat ON itens(codigo_catmat);
CREATE INDEX idx_itens_pdm ON itens(codigo_pdm);
CREATE INDEX idx_itens_uasg ON itens(uasg);
CREATE INDEX idx_itens_vigencia ON itens(vigencia_final);
`;

/** Cria (ou recria) o índice a partir de itens já mapeados. Usado na importação e nos testes. */
interface EscritorIndice { inserir(item: ARPItem): void; concluir(meta: Record<string, string>): number; fechar(): void; }

function abrirEscritor(caminho: string): EscritorIndice {
  const db = abrirBanco(caminho);
  db.exec(SCHEMA);
  db.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;');
  const inserirItem = db.prepare(`INSERT INTO itens (item_json, codigo_catmat, codigo_pdm, uasg, ni_fornecedor, tipo_item, numero_compra, vigencia_inicial, vigencia_final, aceita_adesao) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const inserirFts = db.prepare('INSERT INTO itens_fts (rowid, texto) VALUES (?, ?)');
  const inserirMeta = db.prepare('INSERT INTO meta (chave, valor) VALUES (?, ?)');
  let id = 0;
  db.exec('BEGIN');
  return {
    inserir(item) {
      id++;
      inserirItem.run(JSON.stringify(Object.fromEntries(Object.entries(item).filter(([,v]) => v !== undefined && v !== null && v !== ''))), item.codigoCatmat ?? '', String(item.codigoPdm ?? ''),
        item.codigoUnidadeGerenciadora ?? '', item.niFornecedor ?? '', item.tipoItem ?? '',
        item.numeroCompra ?? '', (item.dataVigenciaInicial || '').slice(0, 10),
        (item.dataVigenciaFinal || '').slice(0, 10),
        item.aceitaAdesaoFonte === undefined ? null : item.aceitaAdesaoFonte ? 1 : 0);
      inserirFts.run(id, textoIndexavel(item));
      if (id % 50000 === 0) { db.exec('COMMIT'); db.exec('BEGIN'); }
    },
    concluir(meta) {
      for (const [chave, valor] of Object.entries(meta)) inserirMeta.run(chave, valor);
      inserirMeta.run('total_itens', String(id));
      db.exec('COMMIT');
      return id;
    },
    fechar() { db.close(); },
  };
}

export function criarIndice(caminho: string, itens: ARPItem[], meta: Record<string, string>): number {
  const escritor = abrirEscritor(caminho);
  try {
    for (const item of itens) escritor.inserir(item);
    return escritor.concluir(meta);
  } finally { escritor.fechar(); }
}

export interface ResultadoIndice {
  items: ARPItem[];
  total: number;
  sinonimosAplicados: string[];
}

/** Busca no índice com ranking FTS5 e filtros estruturados. */
export function buscarNoIndice(caminho: string, params: SearchFilters, hoje: string, teto = 5000): ResultadoIndice {
  const db = abrirBanco(caminho);
  try {
    const { grupos, sinonimosAplicados } = expandirTermos(params.palavraChave || '');
    const condicoes: string[] = ['(i.vigencia_final = \'\' OR i.vigencia_final >= ?)', '(i.vigencia_inicial = \'\' OR i.vigencia_inicial <= ?)'];
    const valores: unknown[] = [hoje, hoje];
    const filtro = (coluna: string, valor: string | undefined) => {
      if (valor) { condicoes.push(`i.${coluna} = ?`); valores.push(valor); }
    };
    filtro('codigo_catmat', params.codigoCatmat);
    filtro('codigo_pdm', params.codigoPdm);
    filtro('uasg', params.codigoUnidadeGerenciadoraFiltro);
    filtro('ni_fornecedor', params.niFornecedor);
    filtro('tipo_item', params.tipoItem);
    filtro('numero_compra', params.numeroCompra);
    if (params.dataVigenciaFinalMin) { condicoes.push('i.vigencia_final >= ?'); valores.push(params.dataVigenciaFinalMin); }
    if (params.dataVigenciaFinalMax) { condicoes.push('i.vigencia_final <= ?'); valores.push(params.dataVigenciaFinalMax); }

    let sql: string;
    if (grupos.length > 0) {
      const match = grupos.map(grupo => `(${grupo.map(termo => `"${termo}"*`).join(' OR ')})`).join(' AND ');
      sql = `SELECT i.item_json AS json, COUNT(*) OVER () AS total FROM itens_fts JOIN itens i ON i.id = itens_fts.rowid
             WHERE itens_fts MATCH ? AND ${condicoes.join(' AND ')} ORDER BY itens_fts.rank, i.vigencia_final LIMIT ?`;
      valores.unshift(match);
    } else {
      sql = `SELECT i.item_json AS json, COUNT(*) OVER () AS total FROM itens i
             WHERE ${condicoes.join(' AND ')} ORDER BY i.vigencia_final LIMIT ?`;
    }
    valores.push(teto);
    const linhas = db.prepare(sql).all(...valores);
    return {
      items: linhas.map(linha => JSON.parse(String(linha.json)) as ARPItem),
      total: linhas.length ? Number(linhas[0].total) : 0,
      sinonimosAplicados,
    };
  } finally { db.close(); }
}

function lerMeta(caminho: string): Record<string, string> | null {
  try {
    const db = abrirBanco(caminho);
    try {
      const linhas = db.prepare('SELECT chave, valor FROM meta').all();
      return Object.fromEntries(linhas.map(linha => [String(linha.chave), String(linha.valor)]));
    } finally { db.close(); }
  } catch { return null; }
}

async function importarBase(caminho: string, hoje: string): Promise<{ anos: number[]; atualizadaEm: string | null; total: number }> {
  const anoAtual = Number(hoje.slice(0, 4));
  const anos = [anoAtual, anoAtual - 1];
  const arquivos = (await Promise.all(anos.map(ano => garantirArquivoBaseCsv(ano))))
    .filter((arquivo): arquivo is { arquivo: string; mtime: number; geradaEm: string | null } => arquivo !== null);
  if (arquivos.length === 0) throw new Error('Base local indisponível (download não concluído).');
  const atualizadaEm = arquivos.map(a => a.geradaEm).filter(Boolean).sort()[0]
    ?? new Date(Math.min(...arquivos.map(a => a.mtime))).toISOString();
  const assinatura = arquivos.map(a => `${a.arquivo}:${a.geradaEm ?? a.mtime}`).join('|');

  const metaAtual = lerMeta(caminho);
  if (metaAtual?.assinatura === assinatura) {
    return { anos, atualizadaEm, total: Number(metaAtual.total_itens || 0) };
  }

  const temporario = `${caminho}.tmp`;
  await rm(temporario, { force: true });
  const escritor = abrirEscritor(temporario);
  let total = 0;
  try {
    for (const { arquivo } of arquivos) {
      const zipBuffer = await readFile(arquivo);
      let colunas: string[] | null = null;
      for await (const linha of linhasDoZipBaseCsv(zipBuffer)) {
        if (!linha) continue;
        if (!colunas) { colunas = parseCsvLine(linha.replace(/^\uFEFF/, '').trim()); continue; }
        const item = linhaCsvParaItem(colunas, parseCsvLine(linha));
        // Índice guarda só itens vigentes hoje: é o universo da busca local.
        if (item && (!item.dataVigenciaFinal || item.dataVigenciaFinal.slice(0, 10) >= hoje)
          && (!item.dataVigenciaInicial || item.dataVigenciaInicial.slice(0, 10) <= hoje)) escritor.inserir(item);
      }
    }
    total = escritor.concluir({ assinatura, atualizadaEm, anos: anos.join(',') });
  } finally { escritor.fechar(); }
  await rename(temporario, caminho);
  return { anos, atualizadaEm, total };
}

/**
 * Busca na base local pelo índice SQLite; se o índice falhar, cai para a
 * varredura CSV declarando a fonte usada.
 */
export async function buscarNaBaseLocal(params: SearchFilters, hoje: string) {
  try {
    const dir = join(appCacheRoot(), 'sqlite-index');
    await mkdir(dir, { recursive: true });
    const caminho = join(dir, 'atas-itens.sqlite');
    const base = await importarBase(caminho, hoje);
    const TETO = 5000;
    const { items: coletados, total, sinonimosAplicados } = buscarNoIndice(caminho, params, hoje, TETO);
    const pagina = params.pagina || 1;
    const tamanhoPagina = params.tamanhoPagina || 20;
    const inicio = (pagina - 1) * tamanhoPagina;
    const totalPaginas = Math.max(1, Math.ceil(Math.min(total, TETO) / tamanhoPagina));
    return {
      items: coletados.slice(inicio, inicio + tamanhoPagina),
      totalRegistros: total,
      totalPaginas,
      paginasNavegaveis: totalPaginas,
      paginasRestantes: Math.max(0, totalPaginas - pagina),
      pagina,
      esferaNaoConfirmada: 0,
      fonte: 'base-csv' as const,
      fonteDetalhe: 'indice-sqlite' as const,
      sinonimosAplicados,
      baseCsv: {
        anos: base.anos,
        itensVigentes: base.total,
        atualizadaEm: base.atualizadaEm,
        coletaParcial: total > TETO,
      },
    };
  } catch (error) {
    console.warn('Índice SQLite indisponível; usando varredura CSV.', error);
    const resultado = await buscarNaBaseCsv(params, hoje);
    return { ...resultado, fonteDetalhe: 'varredura-csv' as const, sinonimosAplicados: [] as string[] };
  }
}
