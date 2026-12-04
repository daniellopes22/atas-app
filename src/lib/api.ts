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

interface RawARPItem {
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
 * Na versão web o timeout é de 55s; na versão local, aguarda a resposta ou cancelamento.
 * Após o mapeamento para `ARPItem`,
 * aplica refinamento client-side para `palavraChave` e `apenasVigentesHoje`.
 *
 * @param {SearchFilters} filters - Critérios de busca validados
 * @returns {Promise<ARPItem[]>} Lista de itens normalizados
 * @throws {ARPSearchError} Quando a API excede o timeout ou retorna erro HTTP/rede
 */
export async function fetchARPItems(filters: SearchFilters, options: { local?: boolean; signal?: AbortSignal; referenceDate?: string } = {}): Promise<{ items: ARPItem[]; totalPaginas: number; paginasNavegaveis: number; totalRegistros: number; paginasRestantes: number | null; pagina: number; esferaNaoConfirmada: number }> {
  const params = new URLSearchParams();
  if ((!filters.dataVigenciaInicialMin || !filters.dataVigenciaInicialMax) && !options.referenceDate) {
    throw new ARPSearchError('Não foi possível confirmar a data atual para definir o período de busca.', 503);
  }
  const defaults = options.referenceDate ? getDefaultDateRange(options.referenceDate) : undefined;
  
  if (filters.codigoPdm) params.append('codigoPdm', filters.codigoPdm);
  if (filters.codigoCatmat) params.append('codigoItem', filters.codigoCatmat);
  if (filters.codigoUnidadeGerenciadoraFiltro) params.append('codigoUnidadeGerenciadora', filters.codigoUnidadeGerenciadoraFiltro);
  params.append('dataVigenciaInicialMin', filters.dataVigenciaInicialMin || defaults!.min);
  params.append('dataVigenciaInicialMax', filters.dataVigenciaInicialMax || defaults!.max);
  
  params.append('pagina', String(filters.pagina || 1));
  const pageSize = filters.tamanhoPagina ?? 10;
  params.append('tamanhoPagina', String(pageSize));

  try {
    const response = await axios.get<APIResponse>(`${API_BASE}?${params.toString()}`, {
      timeout: options.local ? 0 : SEARCH_TIMEOUT_MS,
      signal: options.signal,
      headers: { 'Accept': 'application/json' },
    });
    if (!Array.isArray(response.data?.resultado) || !Number.isInteger(response.data.totalPaginas) || !Number.isInteger(response.data.totalRegistros)) {
      throw new ARPSearchError('O Portal de Compras retornou dados inválidos. Tente novamente mais tarde.', 502);
    }
    const items = response.data.resultado;
    
    // Mapear campos da API para nossa interface
    let mappedItems = items.map(mapRawToARPItem);
    
    // Filtro local por palavra-chave na descriÃ§Ã£o
    if (filters.palavraChave) {
      const keyword = filters.palavraChave.toLowerCase();
      mappedItems = mappedItems.filter((item: ARPItem) => 
        item.descricaoItem?.toLowerCase().includes(keyword) ||
        item.marcaModelo?.toLowerCase().includes(keyword) ||
        item.numeroAta?.toLowerCase().includes(keyword) ||
        item.numeroControlePncpAta?.toLowerCase().includes(keyword)
      );
    }

    // Filtro: apenas atas vigentes hoje
    if (filters.apenasVigentesHoje) {
      if (!options.referenceDate) throw new ARPSearchError('Não foi possível confirmar a data atual para verificar a vigência.', 503);
      mappedItems = mappedItems.filter((item: ARPItem) => {
          const dataFinal = item.dataVigenciaFinal?.slice(0, 10);
          return !!dataFinal && dataFinal >= options.referenceDate!;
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
      const totalPaginas = Math.max(response.data.totalPaginas, Math.ceil(response.data.totalRegistros / pageSize));
      return { items: mappedItems, totalPaginas: response.data.totalPaginas, paginasNavegaveis: totalPaginas, totalRegistros: response.data.totalRegistros, paginasRestantes: Number.isInteger(response.data.paginasRestantes) ? response.data.paginasRestantes : null, pagina: filters.pagina || 1, esferaNaoConfirmada };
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
function mapRawToARPItem(raw: RawARPItem): ARPItem {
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
export { enrichWithPncpLinks, enrichWithSaldoAdesao, calcularSaldoAdesao, formatContatoPlanilha } from './links';
export { fetchFornecedorContato } from './supplierData';
  