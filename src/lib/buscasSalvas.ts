/**
 * @module lib/buscasSalvas
 * Buscas salvas e histórico local do agente (localStorage no desenho atual).
 * Guarda apenas os filtros digitados pelo usuário — nenhum dado de fonte é
 * inventado ou congelado como se fosse atual.
 */
import type { SearchFilters } from '@/types';

export const SAVED_SEARCHES_STORAGE_KEY = 'atas-app-buscas-salvas-v1';
export const MAX_SAVED_SEARCHES = 30;

export interface BuscaSalva {
  id: string;
  nome: string;
  filtros: SearchFilters;
  /** ISO da última vez que a busca foi salva ou reaberta. */
  atualizadaEm: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeFilters(value: unknown): SearchFilters | null {
  if (!isRecord(value)) return null;
  const esfera = Array.isArray(value.esfera)
    ? value.esfera.filter((entry): entry is 'F' | 'E' | 'M' => entry === 'F' || entry === 'E' || entry === 'M')
    : [];
  const text = (key: string) => (typeof value[key] === 'string' ? (value[key] as string).slice(0, 300) : undefined);
  return {
    codigoPdm: text('codigoPdm'),
    codigoCatmat: text('codigoCatmat'),
    codigoUnidadeGerenciadoraFiltro: text('codigoUnidadeGerenciadoraFiltro'),
    palavraChave: text('palavraChave'),
    tipoItem: text('tipoItem'),
    niFornecedor: text('niFornecedor'),
    codigoModalidadeCompra: text('codigoModalidadeCompra'),
    numeroCompra: text('numeroCompra'),
    uf: text('uf'),
    esfera: esfera.length ? esfera : ['F'],
    dataVigenciaInicialMin: text('dataVigenciaInicialMin'),
    dataVigenciaInicialMax: text('dataVigenciaInicialMax'),
    dataVigenciaFinalMin: text('dataVigenciaFinalMin'),
    dataVigenciaFinalMax: text('dataVigenciaFinalMax'),
    apenasVigentesHoje: value.apenasVigentesHoje !== false,
    fonte: value.fonte === 'base-csv' ? 'base-csv' : 'api',
    pagina: 1,
    tamanhoPagina: [10, 20, 50, 100, 500].includes(Number(value.tamanhoPagina)) ? Number(value.tamanhoPagina) : 100,
  };
}

/** Lê e valida a lista salva; entrada inválida é descartada, nunca quebra a tela. */
export function parseSavedSearches(raw: string | null): BuscaSalva[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: BuscaSalva[] = [];
    for (const entry of parsed) {
      if (!isRecord(entry)) continue;
      const filtros = sanitizeFilters(entry.filtros);
      if (!filtros || typeof entry.id !== 'string' || typeof entry.nome !== 'string' || !entry.nome.trim()) continue;
      result.push({
        id: entry.id.slice(0, 80),
        nome: entry.nome.trim().slice(0, 80),
        filtros,
        atualizadaEm: typeof entry.atualizadaEm === 'string' ? entry.atualizadaEm : '',
      });
      if (result.length >= MAX_SAVED_SEARCHES) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function serializeSavedSearches(searches: BuscaSalva[]): string {
  return JSON.stringify(searches.slice(0, MAX_SAVED_SEARCHES));
}

/** Nome sugerido a partir dos filtros, para o agente não precisar inventar um. */
export function suggestSearchName(filters: SearchFilters): string {
  const parts = [
    filters.palavraChave?.trim(),
    filters.codigoCatmat ? `CATMAT ${filters.codigoCatmat}` : '',
    filters.uf ? `UF ${filters.uf}` : '',
    filters.fonte === 'base-csv' ? 'base local' : '',
  ].filter(Boolean);
  return (parts.join(' · ') || 'Busca sem descrição').slice(0, 80);
}

/** Acrescenta (ou atualiza pelo nome) uma busca, mais recente primeiro. */
export function upsertSavedSearch(searches: BuscaSalva[], nome: string, filtros: SearchFilters, agoraIso: string): BuscaSalva[] {
  const cleanName = nome.trim().slice(0, 80) || suggestSearchName(filtros);
  const existing = searches.find(search => search.nome.toLocaleLowerCase('pt-BR') === cleanName.toLocaleLowerCase('pt-BR'));
  const entry: BuscaSalva = {
    id: existing?.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    nome: cleanName,
    filtros: { ...filtros, pagina: 1 },
    atualizadaEm: agoraIso,
  };
  return [entry, ...searches.filter(search => search.id !== entry.id)].slice(0, MAX_SAVED_SEARCHES);
}

export function removeSavedSearch(searches: BuscaSalva[], id: string): BuscaSalva[] {
  return searches.filter(search => search.id !== id);
}
