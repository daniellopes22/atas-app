/**
 * @module lib/csvBase
 * Base local CSV oficial do repositório de dados abertos: download semanal, leitura em fluxo e busca sem depender da API.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInflateRaw } from 'node:zlib';
import { Readable } from 'node:stream';
import type { ARPItem, SearchFilters } from '@/types';
import { mapRawToARPItem, matchesKeyword, type RawARPItem } from './api';
import { appCacheRoot } from './persistentCache';

/**
 * Base local CSV oficial (repositório de dados abertos do Compras.gov.br).
 * Arquivos semanais atas_itens_{ano}.csv.zip em
 * https://repositorio.dados.gov.br/seges/comprasgov/arp/
 * Permite pesquisar por descrição/especificação sem depender da API.
 */

const REPOSITORIO = 'https://repositorio.dados.gov.br/seges/comprasgov/arp';
const MAX_IDADE_MS = 8 * 24 * 60 * 60 * 1000; // atualização semanal (sábados)

export interface CsvBaseStatus {
  anos: number[];
  itensVigentes: number;
  atualizadaEm: string | null;
}


export function parseCsvLine(line: string): string[] {
  const campos: string[] = [];
  let atual = '';
  let entreAspas = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (entreAspas) {
      if (char === '"') {
        if (line[i + 1] === '"') { atual += '"'; i++; }
        else entreAspas = false;
      } else atual += char;
    } else if (char === '"') entreAspas = true;
    else if (char === ';') { campos.push(atual); atual = ''; }
    else atual += char;
  }
  campos.push(atual);
  return campos;
}

function numero(valor: string | undefined): number {
  const parsed = Number(valor);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function linhaCsvParaItem(colunas: string[], valores: string[]): ARPItem | null {
  const get = (nome: string) => valores[colunas.indexOf(nome)] ?? '';
  if (get('item_excluido') === 'True') return null;
  const raw: RawARPItem = {
    numeroControlePncpAta: get('numero_controle_pncp_ata'),
    numeroAtaRegistroPreco: get('numero_ata_registro_preco'),
    numeroItem: get('numero_item'),
    codigoItem: numero(get('codigo_item')),
    descricaoItem: get('descricao_item'),
    tipoItem: get('tipo_item'),
    quantidadeHomologadaItem: numero(get('quantidade_homologada_item')),
    classificacaoFornecedor: get('classificacao_fornecedor'),
    niFornecedor: get('ni_fornecedor'),
    nomeRazaoSocialFornecedor: get('nome_razao_social_fornecedor'),
    quantidadeHomologadaVencedor: numero(get('quantidade_homologada_vencedor')),
    valorUnitario: numero(get('valor_unitario')),
    valorTotal: numero(get('valor_total')),
    maximoAdesao: numero(get('maximo_adesao')),
    nomeUnidadeGerenciadora: get('nome_unidade_gerenciadora'),
    nomeModalidadeCompra: get('nome_modalidade_compra'),
    idCompra: get('id_compra'),
    numeroControlePncpCompra: get('numero_controle_pncp_compra'),
    dataHoraInclusao: get('data_hora_inclusao'),
    dataHoraAtualizacao: get('data_hora_atualizacao'),
    quantidadeEmpenhada: numero(get('quantidade_empenhada')),
    percentualMaiorDesconto: numero(get('percentual_maior_desconto')),
    situacaoSicaf: get('situacao_sicaf'),
    dataHoraExclusao: get('data_hora_exclusao'),
    itemExcluido: false,
    codigoPdm: numero(get('codigo_pdm')),
    nomePdm: get('nome_pdm'),
    codigoUnidadeGerenciadora: get('codigo_unidade_gerenciadora'),
    numeroCompra: get('numero_compra'),
    anoCompra: get('ano_compra'),
    codigoModalidadeCompra: get('codigo_modalidade_compra'),
    dataAssinatura: get('data_assinatura'),
    dataVigenciaInicial: get('data_vigencia_inicial'),
    dataVigenciaFinal: get('data_vigencia_final'),
  } as RawARPItem;
  const item = mapRawToARPItem(raw);
  const aceita = get('aceita_adesao');
  if (aceita === 'True' || aceita === 'False') item.aceitaAdesaoFonte = aceita === 'True';
  return item;
}

async function baixarArquivo(ano: number, destino: string): Promise<boolean> {
  try {
    const response = await fetch(`${REPOSITORIO}/${ano}/atas_itens_${ano}.csv.zip`, {
      signal: AbortSignal.timeout(180_000),
    });
    if (!response.ok) return false;
    await writeFile(destino, Buffer.from(await response.arrayBuffer()));
    // Data de geração da base na fonte (atualização semanal, sábados),
    // para a mensagem de contingência relatar a última atualização real.
    const geradaEm = response.headers.get('last-modified');
    await writeFile(`${destino}.meta.json`, JSON.stringify({ geradaEm }), 'utf8');
    return true;
  } catch (error) {
    console.warn(`Base CSV ${ano}: download falhou.`, error);
    return false;
  }
}

export async function garantirArquivoBaseCsv(ano: number): Promise<{ arquivo: string; mtime: number; geradaEm: string | null } | null> {
  const dir = join(appCacheRoot(), 'csv-base');
  await mkdir(dir, { recursive: true });
  const arquivo = join(dir, `atas_itens_${ano}.csv.zip`);
  let mtime: number | null = null;
  try { mtime = (await stat(arquivo)).mtimeMs; } catch { /* ainda não baixado */ }
  if (mtime === null || Date.now() - mtime > MAX_IDADE_MS) {
    if (await baixarArquivo(ano, arquivo)) mtime = Date.now();
    else if (mtime === null) return null;
  }
  let geradaEm: string | null = null;
  try {
    const meta = JSON.parse(await readFile(`${arquivo}.meta.json`, 'utf8')) as { geradaEm?: string | null };
    geradaEm = meta.geradaEm ? new Date(meta.geradaEm).toISOString() : null;
  } catch { /* base baixada antes do registro de metadados */ }
  return { arquivo, mtime, geradaEm };
}

/**
 * Itera as linhas do único CSV dentro do .zip oficial, descompactando em
 * fluxo (deflate) sem materializar o arquivo inteiro.
 */
export async function* linhasDoZipBaseCsv(zipBuffer: Buffer): AsyncGenerator<string> {
  // Cabeçalho local do ZIP: assinatura PK\x03\x04, método no offset 8,
  // tamanhos de nome/extra nos offsets 26/28.
  if (zipBuffer.readUInt32LE(0) !== 0x04034b50) throw new Error('Arquivo da base CSV em formato inesperado.');
  const metodo = zipBuffer.readUInt16LE(8);
  const inicioDados = 30 + zipBuffer.readUInt16LE(26) + zipBuffer.readUInt16LE(28);
  const comprimido = zipBuffer.subarray(inicioDados);
  const fluxo = metodo === 8
    ? Readable.from(comprimido).pipe(createInflateRaw())
    : Readable.from(comprimido);
  fluxo.setEncoding('utf8');
  let resto = '';
  for await (const pedaco of fluxo) {
    resto += pedaco as string;
    let corte = resto.indexOf('\n');
    while (corte >= 0) {
      yield resto.slice(0, corte).replace(/\r$/, '');
      resto = resto.slice(corte + 1);
      corte = resto.indexOf('\n');
    }
  }
  if (resto) yield resto.replace(/\r$/, '');
}

/**
 * Pesquisa na base local varrendo os arquivos em fluxo. São centenas de
 * milhares de itens vigentes: nada é retido além dos que casam com os
 * filtros (com teto de coleta declarado quando a busca é genérica demais).
 */
export async function buscarNaBaseCsv(params: SearchFilters, hoje: string) {
  const anoAtual = Number(hoje.slice(0, 4));
  const anos = [anoAtual, anoAtual - 1];
  const arquivos = (await Promise.all(anos.map(ano => garantirArquivoBaseCsv(ano))))
    .filter((arquivo): arquivo is { arquivo: string; mtime: number; geradaEm: string | null } => arquivo !== null);
  if (arquivos.length === 0) throw new Error('Base local CSV indisponível (download não concluído).');

  const termos = (params.palavraChave || '').toUpperCase().split(/\s+/).filter(Boolean);
  const TETO_COLETA = 5000;
  const coletados: ARPItem[] = [];
  let total = 0;
  let vigentes = 0;

  for (const { arquivo } of arquivos) {
    const zipBuffer = await readFile(arquivo);
    let colunas: string[] | null = null;
    for await (const linha of linhasDoZipBaseCsv(zipBuffer)) {
      if (!linha) continue;
      if (!colunas) {
        colunas = parseCsvLine(linha.replace(/^\uFEFF/, '').trim());
        continue;
      }
      // Pré-filtro barato na linha crua antes de parsear os 36 campos.
      if (termos.length > 0) {
        const maiuscula = linha.toUpperCase();
        const casaTermo = (termo: string) => maiuscula.includes(termo)
          || maiuscula.includes(termo.replace(/(\d)([A-Z])/g, '$1 $2').replace(/([A-Z])(\d)/g, '$1 $2'));
        if (!termos.every(casaTermo)) continue;
      }
      const item = linhaCsvParaItem(colunas, parseCsvLine(linha));
      if (!item) continue;
      if (item.dataVigenciaFinal && item.dataVigenciaFinal.slice(0, 10) < hoje) continue;
      if (item.dataVigenciaInicial && item.dataVigenciaInicial.slice(0, 10) > hoje) continue;
      vigentes++;
      if (params.codigoCatmat && item.codigoCatmat !== params.codigoCatmat) continue;
      if (params.codigoPdm && String(item.codigoPdm) !== params.codigoPdm) continue;
      if (params.codigoUnidadeGerenciadoraFiltro && item.codigoUnidadeGerenciadora !== params.codigoUnidadeGerenciadoraFiltro) continue;
      if (params.niFornecedor && item.niFornecedor !== params.niFornecedor) continue;
      if (params.tipoItem && item.tipoItem !== params.tipoItem) continue;
      if (params.numeroCompra && item.numeroCompra !== params.numeroCompra) continue;
      if (params.dataVigenciaFinalMin && item.dataVigenciaFinal.slice(0, 10) < params.dataVigenciaFinalMin) continue;
      if (params.dataVigenciaFinalMax && item.dataVigenciaFinal.slice(0, 10) > params.dataVigenciaFinalMax) continue;
      if (params.palavraChave && !matchesKeyword(item, params.palavraChave)) continue;
      total++;
      if (coletados.length < TETO_COLETA) coletados.push(item);
    }
  }

  coletados.sort((a, b) => a.dataVigenciaFinal.localeCompare(b.dataVigenciaFinal));
  const pagina = params.pagina || 1;
  const tamanhoPagina = params.tamanhoPagina || 20;
  const inicio = (pagina - 1) * tamanhoPagina;
  const totalPaginas = Math.max(1, Math.ceil(Math.min(total, TETO_COLETA) / tamanhoPagina));
  return {
    items: coletados.slice(inicio, inicio + tamanhoPagina),
    totalRegistros: total,
    totalPaginas,
    paginasNavegaveis: totalPaginas,
    paginasRestantes: Math.max(0, totalPaginas - pagina),
    pagina,
    esferaNaoConfirmada: 0,
    fonte: 'base-csv' as const,
    baseCsv: {
      anos,
      itensVigentes: vigentes,
      atualizadaEm: arquivos.map(arquivo => arquivo.geradaEm).filter(Boolean).sort()[0]
        ?? new Date(Math.min(...arquivos.map(arquivo => arquivo.mtime))).toISOString(),
      coletaParcial: total > TETO_COLETA,
    } satisfies CsvBaseStatus & { coletaParcial: boolean },
  };
}
