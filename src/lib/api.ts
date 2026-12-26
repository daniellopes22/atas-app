/**
 * @fileoverview Cliente HTTP para a API de Dados Abertos do Compras.gov.br (Módulo ARP).
 *
 * @module lib/api
 * @description Responsável por consultar itens de Atas de Registro de Preços com timeout
 * explícito, normalizar o payload bruto em `ARPItem` e aplicar filtros locais
 * complementares (palavra-chave e vigência na data atual).
 */
import axios from 'axios';
import { z } from 'zod';
import { ARPItem, SearchFilters } from '@/types';
import { consultarEsfera } from '@/lib/esfera';
import { getDefaultDateRange } from '@/lib/referenceDate';
import { consultarUasgsUf, pertenceAUf } from '@/lib/uasgUf';
import { itemParaPlanilhaSchema } from '@/lib/validation';
import { readPersistentCache, writePersistentCache } from '@/lib/persistentCache';

const API_BASE = 'https://dadosabertos.compras.gov.br/modulo-arp/2_consultarARPItem';
const SEARCH_TIMEOUT_MS = 55_000;
const DETAILS_TIMEOUT_MS = 15_000;
const searchCacheTtlMs = 30 * 60 * 1000;

const searchResultSchema = z.object({
  items: z.array(itemParaPlanilhaSchema),
  totalPaginas: z.number().int().nonnegative(),
  paginasNavegaveis: z.number().int().nonnegative(),
  totalRegistros: z.number().int().nonnegative(),
  paginasRestantes: z.number().int().nonnegative().nullable(),
  pagina: z.number().int().positive(),
  esferaNaoConfirmada: z.number().int().nonnegative(),
  buscaAmpla: z.object({
    paginasVarridas: z.number().int().nonnegative(),
    totalPaginasFonte: z.number().int().nonnegative(),
    parcial: z.boolean(),
  }).optional(),
});

type SearchResult = z.infer<typeof searchResultSchema>;
const searchInFlight = new Map<string, Promise<SearchResult>>();

export async function fetchARPItemsWithCache(
  filters: SearchFilters,
  options: { local?: boolean; signal?: AbortSignal; referenceDate?: string } = {},
): Promise<{ result: SearchResult; cacheStatus: 'HIT' | 'MISS' }> {
  const key = JSON.stringify({ filters, referenceDate: options.referenceDate });
  const cached = searchResultSchema.safeParse(await readPersistentCache<unknown>('arp-search', key));
  if (cached.success) return { result: cached.data, cacheStatus: 'HIT' };

  const pending = searchInFlight.get(key);
  if (pending) return { result: await pending, cacheStatus: 'HIT' };

  const request = fetchARPItems(filters, options).then(async result => {
    const parsed = searchResultSchema.parse(result);
    await writePersistentCache('arp-search', key, parsed, searchCacheTtlMs);
    return parsed;
  }).finally(() => searchInFlight.delete(key));
  searchInFlight.set(key, request);
  return { result: await request, cacheStatus: 'MISS' };
}

export class ARPSearchError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ARPSearchError';
  }
}

interface APIResponse {
  resultado: RawARPItem[];
  totalRegistros: number;
  totalPaginas: number;
  paginasRestantes: number;
}

export interface RawARPItem {
  // Apenas campos que sÃ£o realmente Ãºnicos na resposta da API
  numeroControlePncpAta: string;
  numeroAtaRegistroPreco: string;
  numeroItem: string;
  codigoItem: number;
  descricaoItem: string;
  tipoItem: string;
  quantidadeHomologadaItem: number;
  classificacaoFornecedor: string;
  niFornecedor: string;
  nomeRazaoSocialFornecedor: string;
  quantidadeHomologadaVencedor: number;
  valorUnitario: number;
  valorTotal: number;
  maximoAdesao: number;
  nomeUnidadeGerenciadora: string;
  nomeModalidadeCompra: string;
  idCompra: string;
  numeroControlePncpCompra: string;
  dataHoraInclusao: string;
  dataHoraAtualizacao: string;
  quantidadeEmpenhada: number;
  percentualMaiorDesconto: number;
  situacaoSicaf: string;
  dataHoraExclusao: string;
  itemExcluido: boolean;
  codigoPdm: number;
  nomePdm: string;
  codigoUnidadeGerenciadora?: string;
  numeroCompra?: string;
  anoCompra?: string;
  codigoModalidadeCompra?: string;
  dataAssinatura?: string;
  dataVigenciaInicial?: string;
  dataVigenciaFinal?: string;
  codigoOrgao?: number;
  nomeOrgao?: string;
  linkAtaPNCP?: string;
  linkCompraPNCP?: string;
  statusAta?: string;
  ataExcluido?: boolean;
}

/**
 * Consulta itens de Atas de Registro de Preços na API pública do Compras.gov.br.
 *
 * @description Executa requisição GET em `2_consultarARPItem` com tamanho de página selecionado.
 * Timeout de 55s por página também no modo local: sem teto, a contingência pela base CSV nunca entrava quando a API travava (evidência em 26/12/2026, busca sem resposta por 4 min).
 * Após o mapeamento para `ARPItem`,
 * aplica refinamento client-side para `palavraChave` e `apenasVigentesHoje`.
 *
 * @param {SearchFilters} filters - Critérios de busca validados
 * @returns {Promise<ARPItem[]>} Lista de itens normalizados
 * @throws {ARPSearchError} Quando a API excede o timeout ou retorna erro HTTP/rede
 */
function normalizeSearchText(value: string): string {
  return value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Busca ampla por especificação: cada termo digitado precisa aparecer na
 * descrição (ou PDM, órgão, fornecedor, número da ata/controle PNCP).
 * "computador 16gb ssd" encontra a descrição com essas características,
 * mesmo com o CATMAT genérico. Espaços dentro da especificação são
 * ignorados ("16 GB" casa com "16gb").
 */
export function matchesKeyword(item: ARPItem, palavraChave: string): boolean {
  const terms = normalizeSearchText(palavraChave).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = normalizeSearchText([
    item.descricaoItem, item.nomePdm, item.marcaModelo, item.orgaoNome,
    item.nomeRazaoSocialFornecedor, item.numeroAta, item.numeroControlePncpAta,
  ].filter(Boolean).join(' '));
  const compact = haystack.replace(/[^a-z0-9]/g, '');
  return terms.every(term => haystack.includes(term) || compact.includes(term.replace(/[^a-z0-9]/g, '')));
}

export interface BuscaAmplaInfo {
  paginasVarridas: number;
  totalPaginasFonte: number;
  parcial: boolean;
}

export async function fetchARPItems(filters: SearchFilters, options: { local?: boolean; signal?: AbortSignal; referenceDate?: string } = {}): Promise<{ items: ARPItem[]; totalPaginas: number; paginasNavegaveis: number; totalRegistros: number; paginasRestantes: number | null; pagina: number; esferaNaoConfirmada: number; buscaAmpla?: BuscaAmplaInfo }> {
  if ((!filters.dataVigenciaInicialMin || !filters.dataVigenciaInicialMax) && !options.referenceDate) {
    throw new ARPSearchError('Não foi possível confirmar a data atual para definir o período de busca.', 503);
  }
  const defaults = options.referenceDate ? getDefaultDateRange(options.referenceDate) : undefined;
  const pageSize = filters.tamanhoPagina ?? 10;
  const pagina = filters.pagina || 1;

  const baseParams = new URLSearchParams();
  if (filters.codigoPdm) baseParams.append('codigoPdm', filters.codigoPdm);
  if (filters.codigoCatmat) baseParams.append('codigoItem', filters.codigoCatmat);
  if (filters.codigoUnidadeGerenciadoraFiltro) baseParams.append('codigoUnidadeGerenciadora', filters.codigoUnidadeGerenciadoraFiltro);
  if (filters.tipoItem) baseParams.append('tipoItem', filters.tipoItem);
  if (filters.niFornecedor) baseParams.append('niFornecedor', filters.niFornecedor);
  if (filters.codigoModalidadeCompra) baseParams.append('codigoModalidadeCompra', filters.codigoModalidadeCompra);
  if (filters.numeroCompra) baseParams.append('numeroCompra', filters.numeroCompra);
  baseParams.append('dataVigenciaInicialMin', filters.dataVigenciaInicialMin || defaults!.min);
  baseParams.append('dataVigenciaInicialMax', filters.dataVigenciaInicialMax || defaults!.max);

  async function fetchPage(page: number, size: number): Promise<APIResponse> {
    const params = new URLSearchParams(baseParams);
    params.append('pagina', String(page));
    params.append('tamanhoPagina', String(size));
    const response = await axios.get<APIResponse>(`${API_BASE}?${params.toString()}`, {
      timeout: SEARCH_TIMEOUT_MS,
      signal: options.signal,
      headers: { 'Accept': 'application/json' },
    });
    if (!Array.isArray(response.data?.resultado) || !Number.isInteger(response.data.totalPaginas) || !Number.isInteger(response.data.totalRegistros)) {
      throw new ARPSearchError('O Portal de Compras retornou dados inválidos. Tente novamente mais tarde.', 502);
    }
    return response.data;
  }

  async function applyLocalFilters(input: ARPItem[]): Promise<{ items: ARPItem[]; esferaNaoConfirmada: number }> {
    let mappedItems = input;
    if (filters.palavraChave) {
      mappedItems = mappedItems.filter(item => matchesKeyword(item, filters.palavraChave!));
    }
    if (filters.apenasVigentesHoje) {
      if (!options.referenceDate) throw new ARPSearchError('Não foi possível confirmar a data atual para verificar a vigência.', 503);
      mappedItems = mappedItems.filter(item => {
        const dataInicial = item.dataVigenciaInicial?.slice(0, 10);
        const dataFinal = item.dataVigenciaFinal?.slice(0, 10);
        return !item.itemExcluido && !item.ataExcluido && !!dataFinal &&
          dataFinal >= options.referenceDate! &&
          (!dataInicial || dataInicial <= options.referenceDate!);
      });
    }
    if (filters.dataVigenciaFinalMin || filters.dataVigenciaFinalMax) {
      mappedItems = mappedItems.filter(item => {
        const end = item.dataVigenciaFinal?.slice(0, 10);
        return !!end && (!filters.dataVigenciaFinalMin || end >= filters.dataVigenciaFinalMin) &&
          (!filters.dataVigenciaFinalMax || end <= filters.dataVigenciaFinalMax);
      });
    }
    if (filters.uf) {
      try {
        const codigos = await consultarUasgsUf(filters.uf, options.signal);
        mappedItems = mappedItems.filter(item => pertenceAUf(codigos, item.codigoUnidadeGerenciadora));
      } catch (error) {
        console.error('Erro ao consultar UASGs por UF:', error);
        throw new ARPSearchError('Não foi possível verificar as unidades do estado escolhido. Tente novamente.', 502);
      }
    }
    let esferaNaoConfirmada = 0;
    if (filters.esfera.length < 3) {
      const codigos = [...new Set(mappedItems.map(item => item.codigoUnidadeGerenciadora))];
      const esferas = new Map(await Promise.all(codigos.map(async codigo => {
        try {
          return [codigo, await consultarEsfera(codigo)] as const;
        } catch (error) {
          console.error('Não foi possível consultar a esfera da UASG:', codigo, error);
          return [codigo, undefined] as const;
        }
      })));
      mappedItems = mappedItems.filter(item => {
        const esfera = esferas.get(item.codigoUnidadeGerenciadora);
        if (!esfera) { esferaNaoConfirmada++; return false; }
        item.esfera = esfera;
        return filters.esfera.includes(esfera);
      });
    }
    return { items: mappedItems, esferaNaoConfirmada };
  }

  try {
    // Busca ampla: sem código PDM/CATMAT, a palavra-chave é varrida em
    // várias páginas da fonte (a API não filtra por descrição).
    const buscaAmpla = Boolean(filters.palavraChave?.trim());
    if (!buscaAmpla) {
      const data = await fetchPage(pagina, pageSize);
      const { items, esferaNaoConfirmada } = await applyLocalFilters(data.resultado.map(mapRawToARPItem));
      const totalPaginas = Math.max(data.totalPaginas, Math.ceil(data.totalRegistros / pageSize));
      return { items, totalPaginas: data.totalPaginas, paginasNavegaveis: totalPaginas, totalRegistros: data.totalRegistros, paginasRestantes: Number.isInteger(data.paginasRestantes) ? data.paginasRestantes : null, pagina, esferaNaoConfirmada };
    }

    const scanPageSize = 500;
    const maxScanPages = 12;
    const startedAt = Date.now();
    const first = await fetchPage(1, scanPageSize);
    const totalPaginasFonte = Math.max(first.totalPaginas, Math.ceil(first.totalRegistros / scanPageSize));
    const pagesToScan = Math.min(totalPaginasFonte, maxScanPages);
    const collected: ARPItem[] = first.resultado.map(mapRawToARPItem);
    let paginasVarridas = 1;
    for (let start = 2; start <= pagesToScan; start += 3) {
      if (!options.local && Date.now() - startedAt > 40_000) break;
      const batch = [start, start + 1, start + 2].filter(page => page <= pagesToScan);
      const results = await Promise.all(batch.map(page => fetchPage(page, scanPageSize)));
      for (const data of results) collected.push(...data.resultado.map(mapRawToARPItem));
      paginasVarridas += batch.length;
    }
    const seen = new Set<string>();
    const unique = collected.filter(item => {
      const key = [item.numeroControlePncpAta, item.numeroAta, item.numeroItem, item.niFornecedor, item.codigoUnidadeGerenciadora].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const { items: matched, esferaNaoConfirmada } = await applyLocalFilters(unique);
    const totalRegistros = matched.length;
    const paginasNavegaveis = Math.max(1, Math.ceil(totalRegistros / pageSize));
    const items = matched.slice((pagina - 1) * pageSize, pagina * pageSize);
    return {
      items,
      totalPaginas: paginasNavegaveis,
      paginasNavegaveis,
      totalRegistros,
      paginasRestantes: null,
      pagina,
      esferaNaoConfirmada,
      buscaAmpla: { paginasVarridas, totalPaginasFonte, parcial: paginasVarridas < totalPaginasFonte },
    };
  } catch (error) {
    if (error instanceof ARPSearchError) throw error;
    console.error('Erro ao buscar itens ARP:', error);
    if (axios.isCancel(error) || (error as { code?: string }).code === 'ECONNABORTED') {
      throw new ARPSearchError('O Portal de Compras demorou mais de 55 segundos para responder. Tente novamente mais tarde.', 504);
    }
    throw new ARPSearchError('Não foi possível consultar o Portal de Compras agora. Tente novamente mais tarde.', 502);
  }
}

/**
 * Converte um registro bruto da API Compras.gov.br no contrato interno `ARPItem`.
 *
 * @description Normaliza os campos da fonte sem inventar marca, valor estimado ou esfera.
 *
 * @param {RawARPItem} raw - Objeto retornado em `resultado[]` pela API Compras.gov.br
 * @returns {ARPItem} Item padronizado no modelo de domínio da aplicação
 */
export function mapRawToARPItem(raw: RawARPItem): ARPItem {
  return {
    // Campos diretos da API (Ãºnicos)
    numeroControlePncpAta: raw.numeroControlePncpAta || '',
    numeroAtaRegistroPreco: raw.numeroAtaRegistroPreco || '',
    numeroItem: raw.numeroItem || '',
    codigoItem: raw.codigoItem,
    descricaoItem: raw.descricaoItem || '',
    tipoItem: raw.tipoItem || '',
    quantidadeHomologadaItem: raw.quantidadeHomologadaItem,
    classificacaoFornecedor: raw.classificacaoFornecedor,
    niFornecedor: raw.niFornecedor || '',
    nomeRazaoSocialFornecedor: raw.nomeRazaoSocialFornecedor || '',
    quantidadeHomologadaVencedor: raw.quantidadeHomologadaVencedor,
    valorUnitario: raw.valorUnitario,
    valorTotal: raw.valorTotal,
    maximoAdesao: raw.maximoAdesao,
    nomeUnidadeGerenciadora: raw.nomeUnidadeGerenciadora,
    nomeModalidadeCompra: raw.nomeModalidadeCompra,
    idCompra: raw.idCompra || '',
    numeroControlePncpCompra: raw.numeroControlePncpCompra || '',
    dataHoraInclusao: raw.dataHoraInclusao,
    dataHoraAtualizacao: raw.dataHoraAtualizacao,
    quantidadeEmpenhada: raw.quantidadeEmpenhada,
    percentualMaiorDesconto: raw.percentualMaiorDesconto,
    situacaoSicaf: raw.situacaoSicaf,
    dataHoraExclusao: raw.dataHoraExclusao,
    itemExcluido: raw.itemExcluido,
    codigoPdm: raw.codigoPdm,
    nomePdm: raw.nomePdm,
    codigoUnidadeGerenciadora: raw.codigoUnidadeGerenciadora || '',
    numeroCompra: raw.numeroCompra || '',
    anoCompra: raw.anoCompra || '',
    codigoModalidadeCompra: raw.codigoModalidadeCompra || '',
    dataAssinatura: raw.dataAssinatura || '',
    dataVigenciaInicial: raw.dataVigenciaInicial || '',
    dataVigenciaFinal: raw.dataVigenciaFinal || '',
    codigoOrgao: raw.codigoOrgao,
    nomeOrgao: raw.nomeOrgao,
    statusAta: raw.statusAta,
    ataExcluido: raw.ataExcluido,
    
    // Campos calculados/mapeados para compatibilidade
    numeroAta: raw.numeroAtaRegistroPreco || '',
    numeroItemAta: parseInt(raw.numeroItem, 10) || 0,
    codigoPdmStr: String(raw.codigoPdm || 0),
    codigoCatmat: raw.codigoItem == null ? '' : String(raw.codigoItem),
    marcaModelo: '',
    valorUnitarioEstimado: null,
    valorUnitarioAta: raw.valorUnitario || 0,
    quantidadeAta: raw.quantidadeHomologadaItem || 0,
    uasg: raw.codigoUnidadeGerenciadora || '',
    orgaoNome: raw.nomeUnidadeGerenciadora || '',
    esfera: undefined,
    linkAtaPncp: raw.linkAtaPNCP || '',
    linkEditalPncp: raw.linkCompraPNCP || '',
    linkPropostaItem: '',
    contatoFornecedor: undefined,
    saldoAdesao: undefined,
  };
}

/**
 * Busca os detalhes de um item específico pelo código de controle PNCP da Ata.
 *
 * @param {string} numeroControlePncpAta - Código PNCP completo da Ata
 * @returns {Promise<ARPItem | null>} Primeiro item correspondente ou `null` em caso de ausência/falha
 */
export async function fetchARPItemDetails(numeroControlePncpAta: string): Promise<ARPItem | null> {
  try {
    const params = new URLSearchParams();
    params.append('numeroControlePncpAta', numeroControlePncpAta);
    const response = await axios.get(`https://dadosabertos.compras.gov.br/modulo-arp/2.1_consultarARPItem_Id?${params.toString()}`, {
      timeout: DETAILS_TIMEOUT_MS,
      headers: { 'Accept': 'application/json' },
    });
    
    const items = response.data?.resultado || [];
    if (items.length === 0) return null;
    
    return mapRawToARPItem(items[0]);
  } catch (error) {
    console.error('Erro ao buscar detalhes do item ARP:', error);
    throw new Error('Não foi possível consultar os detalhes no Portal de Compras.');
  }
}

// Re-export from links.ts
export { enrichWithPncpLinks, calcularSaldoAdesao, formatContatoPlanilha } from './links';
export { fetchFornecedorContato } from './supplierData';
  