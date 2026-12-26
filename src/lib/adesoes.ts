/**
 * @module lib/adesoes
 * Consulta de adesões, unidades e saldo oficial do item na API de dados abertos (módulo ARP).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { SaldoAdesao } from '@/types';
import { saldoAdesaoSchema } from './validation';
import { calcularSaldoAdesaoItem } from './saldoAdesao';
import { createRequestLimiter } from './requestLimiter';

const cacheTtlMs = 2 * 60 * 60 * 1000;
const pageSize = 500;
const requestTimeoutMs = 15_000;

export const adesoesSchema = z.object({
  numeroAta: z.string().trim().min(1).max(50),
  unidadeGerenciadora: z.string().regex(/^\d{1,12}$/),
  numeroItem: z.string().regex(/^\d{1,20}$/),
  quantidadeAta: z.number().finite().nonnegative(),
  uasgProprioOrgao: z.string().regex(/^\d{1,12}$/).optional(),
  maximoAdesao: z.number().finite().nonnegative().optional(),
  revalidar: z.boolean().optional(),
});

const apiResponseSchema = z.object({
  resultado: z.array(z.record(z.string(), z.unknown())),
  totalRegistros: z.coerce.number().int().nonnegative().optional(),
  totalPaginas: z.coerce.number().int().nonnegative().optional(),
  paginasRestantes: z.coerce.number().int().nonnegative().optional(),
});

const unidadeSchema = z.object({
  resultado: z.array(z.record(z.string(), z.unknown())),
  totalRegistros: z.coerce.number().int().nonnegative().optional(),
});

type CacheEntry = { expiresAt: number; saldo: SaldoAdesao };
const memoryCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<SaldoAdesao>>();
const withRequestSlot = createRequestLimiter(2);

class ComprasApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'ComprasApiError';
  }
}

async function fetchPortal(url: string): Promise<{ status: number; ok: boolean; data?: unknown }> {
  for (let attempt = 0; ; attempt++) {
    const response = await withRequestSlot(async () => {
      const result = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(requestTimeoutMs),
        cache: 'no-store',
      });
      if (result.ok) return { status: result.status, ok: true, data: await result.json() };
      await result.body?.cancel();
      return { status: result.status, ok: false };
    });
    if (![429, 503].includes(response.status) || attempt >= 2) return response;
    await new Promise(resolve => setTimeout(resolve, 400 * (2 ** attempt)));
  }
}

function cacheKey(item: z.infer<typeof adesoesSchema>): string {
  return ['v3', item.numeroAta, item.unidadeGerenciadora, item.numeroItem, item.quantidadeAta, item.uasgProprioOrgao || '', item.maximoAdesao || ''].join('|');
}

function cacheFile(key: string): string {
  const root = process.env.LOCALAPPDATA || process.env.TEMP || tmpdir();
  const filename = createHash('sha256').update(key).digest('hex') + '.json';
  return join(root, 'atas-app', 'cache', 'adesoes', filename);
}

async function readCached(key: string): Promise<SaldoAdesao | null> {
  const memory = memoryCache.get(key);
  if (memory && memory.expiresAt > Date.now()) return memory.saldo;
  memoryCache.delete(key);
  if (process.env.VERCEL === '1') return null;
  try {
    const entry = JSON.parse(await readFile(cacheFile(key), 'utf8')) as CacheEntry;
    const parsedSaldo = saldoAdesaoSchema.safeParse(entry.saldo);
    if (entry.expiresAt > Date.now() && parsedSaldo.success) {
      memoryCache.set(key, { expiresAt: entry.expiresAt, saldo: parsedSaldo.data });
      return parsedSaldo.data;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Não foi possível ler o cache local de adesões:', error);
  }
  return null;
}

async function writeCached(key: string, saldo: SaldoAdesao): Promise<void> {
  const entry: CacheEntry = { expiresAt: Date.now() + cacheTtlMs, saldo };
  if (memoryCache.size >= 1000 && !memoryCache.has(key)) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
  memoryCache.set(key, entry);
  if (process.env.VERCEL === '1') return;
  try {
    const filepath = cacheFile(key);
    await mkdir(dirname(filepath), { recursive: true });
    await writeFile(filepath, JSON.stringify(entry), 'utf8');
  } catch (error) {
    console.warn('Não foi possível gravar o cache local de adesões:', error);
  }
}

function normalizarUasg(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

async function consultarUnidadeGerenciadora(item: z.infer<typeof adesoesSchema>) {
  const params = new URLSearchParams({
    numeroAta: item.numeroAta,
    unidadeGerenciadora: item.unidadeGerenciadora,
    numeroItem: item.numeroItem,
    tamanhoPagina: String(pageSize),
  });
  const matches: Array<Record<string, unknown>> = [];
  let total: number | undefined;
  let received = 0;

  for (let page = 1; page <= 100; page++) {
    params.set('pagina', String(page));
    const response = await fetchPortal(`https://dadosabertos.compras.gov.br/modulo-arp/3_consultarUnidadesItem?${params}`);
    if (!response.ok) throw new ComprasApiError(`Consulta de unidades retornou HTTP ${response.status}.`, response.status);
    const data = unidadeSchema.parse(response.data);
    if (total !== undefined && data.totalRegistros !== undefined && total !== data.totalRegistros) {
      throw new Error('A lista de unidades mudou durante a consulta.');
    }
    total = data.totalRegistros ?? total;
    received += data.resultado.length;
    matches.push(...data.resultado.filter(row =>
      String(row.tipoUnidade ?? '').toUpperCase() === 'GERENCIADORA' &&
      normalizarUasg(row.codigoUnidade) === normalizarUasg(item.unidadeGerenciadora) &&
      !row.dataHoraExclusao,
    ));
    if (total !== undefined && received > total) throw new Error('A lista de unidades retornada é inconsistente.');
    if (total !== undefined ? received === total : data.resultado.length < pageSize) break;
    if (data.resultado.length === 0) throw new Error('A lista de unidades retornada está incompleta.');
    if (page === 100) throw new Error('Há unidades demais para consultar de uma vez.');
  }
  if (matches.length !== 1) throw new Error('Saldo oficial da unidade gerenciadora não identificado.');
  return matches[0];
}

function aplicarUnidadeOficial(saldo: SaldoAdesao, unidade: Record<string, unknown> | null): void {
  if (!unidade) return;
  const numeroInformado = (value: unknown): number | undefined => {
    if (value === null || value === undefined || (typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim())) return undefined;
    const parsed = typeof value === 'string' && value.includes(',')
      ? Number(value.trim().replace(/\./g, '').replace(',', '.'))
      : Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  };
  const saldoAdesoes = numeroInformado(unidade.saldoAdesoes);
  const limite = numeroInformado(unidade.qtdLimiteAdesao);
  const quantidadeRegistrada = numeroInformado(unidade.quantidadeRegistrada);
  const saldoRemanejamento = numeroInformado(unidade.saldoRemanejamentoEmpenho);
  if (typeof unidade.aceitaAdesao === 'boolean') saldo.aceitaAdesao = unidade.aceitaAdesao;
  if (saldoAdesoes !== undefined) {
    saldo.saldoGlobalInformadoPortal = saldoAdesoes;
    saldo.disponivelParaOrgao = Math.min(saldo.disponivelParaOrgao ?? saldo.saldoDisponivelOrgao, saldoAdesoes);
    saldo.disponivelConsiderandoPendentes = Math.min(
      saldo.disponivelConsiderandoPendentes ?? saldo.disponivelParaOrgao,
      saldoAdesoes,
    );
    saldo.saldoDisponivelOrgao = saldo.disponivelParaOrgao;
    if (saldoAdesoes < saldo.saldoGlobalRestante) saldo.limiteQueRestringe = 'portal';
  }
  if (limite !== undefined) saldo.limiteAdesaoInformado = limite;
  if (quantidadeRegistrada !== undefined) saldo.quantidadeRegistradaUnidade = quantidadeRegistrada;
  if (saldoRemanejamento !== undefined) saldo.saldoRemanejamentoEmpenho = saldoRemanejamento;
  if (unidade.aceitaAdesao === false) {
    saldo.saldoDisponivelOrgao = 0;
    saldo.disponivelParaOrgao = 0;
    saldo.disponivelConsiderandoPendentes = 0;
    saldo.limiteQueRestringe = 'portal';
  }
  saldo.indicador = saldo.saldoDisponivelOrgao <= 0
    ? 'esgotado'
    : saldo.saldoDisponivelOrgao <= saldo.limiteOrgaoCarona * 0.2 ? 'reduzido' : 'disponivel';
}

async function consultarSaldoSemCache(item: z.infer<typeof adesoesSchema>): Promise<SaldoAdesao> {
  const officialUnitPromise = consultarUnidadeGerenciadora(item).catch(error => {
    console.warn('Saldo oficial da unidade gerenciadora indisponível:', error);
    return null;
  });
  const params = new URLSearchParams({
    numeroAta: item.numeroAta,
    unidadeGerenciadora: item.unidadeGerenciadora,
    numeroItem: item.numeroItem,
    tamanhoPagina: String(pageSize),
  });
  const adesoes: Array<Record<string, unknown>> = [];
  let total: number | undefined;
  let validado = false;
  let listaRetornou404 = false;
  const paginasVistas = new Set<string>();

  try {
    for (let page = 1; page <= 100; page++) {
      params.set('pagina', String(page));
      const response = await fetchPortal(`https://dadosabertos.compras.gov.br/modulo-arp/5_consultarAdesoesItem?${params}`);
      if (response.status === 404 && page === 1) {
        listaRetornou404 = true;
        validado = true;
        break;
      }
      if (!response.ok) throw new ComprasApiError(`Consulta de adesões retornou HTTP ${response.status}.`, response.status);
      const parsed = apiResponseSchema.parse(response.data);
      if (total !== undefined && parsed.totalRegistros !== undefined && total !== parsed.totalRegistros) {
        throw new Error('A lista de adesões mudou durante a consulta.');
      }
      total = parsed.totalRegistros ?? total;
      const assinaturaPagina = createHash('sha256').update(JSON.stringify(parsed.resultado)).digest('hex');
      if (parsed.resultado.length > 0 && paginasVistas.has(assinaturaPagina)) {
        throw new Error('A lista de adesões retornada está incompleta.');
      }
      paginasVistas.add(assinaturaPagina);
      adesoes.push(...parsed.resultado);
      if (total !== undefined && adesoes.length > total) {
        throw new Error('A lista de adesões retornada é inconsistente.');
      }
      if (total !== undefined && adesoes.length < total && parsed.resultado.length === 0) {
        throw new Error('A lista de adesões retornada está incompleta.');
      }
      if ((total !== undefined && adesoes.length === total) || (total === undefined && parsed.resultado.length < pageSize)) {
        validado = true;
        break;
      }
      if (page === 100) throw new Error('Há adesões demais para consultar de uma vez. Confirme o saldo no Portal de Compras.');
    }
  } catch (error) {
    const fallback = calcularSaldoAdesaoItem(item.quantidadeAta, [], item.uasgProprioOrgao, item.maximoAdesao);
    fallback.fonte = 'estimativa';
    fallback.statusValidacao = 'fallback_teto_legal';
    fallback.quantidadeSolicitadaCompleta = false;
    fallback.quantidadeAceitaCompleta = false;
    fallback.situacaoCompleta = false;
    fallback.uasgProprioOrgao = item.uasgProprioOrgao;
    aplicarUnidadeOficial(fallback, await officialUnitPromise);
    console.warn('Consulta de adesões falhou; exibindo apenas os tetos legais:', error);
    return fallback;
  }

  const saldo = calcularSaldoAdesaoItem(item.quantidadeAta, adesoes, item.uasgProprioOrgao, item.maximoAdesao);
  saldo.statusValidacao = adesoes.length === 0 ? 'validado_sem_adesoes' : 'validado_oficial';
  saldo.fonte = 'oficial';
  saldo.uasgProprioOrgao = item.uasgProprioOrgao;
  if (!validado) {
    saldo.statusValidacao = 'fallback_teto_legal';
    saldo.fonte = 'estimativa';
    saldo.quantidadeSolicitadaCompleta = false;
    saldo.quantidadeAceitaCompleta = false;
    saldo.situacaoCompleta = false;
  }
  const unidade = await officialUnitPromise;
  if (listaRetornou404 && !unidade) {
    // HTTP 404 sem unidade gerenciadora identificada não comprova ausência de adesões.
    saldo.statusValidacao = 'fallback_teto_legal';
    saldo.fonte = 'estimativa';
    saldo.quantidadeSolicitadaCompleta = false;
    saldo.quantidadeAceitaCompleta = false;
    saldo.situacaoCompleta = false;
  }
  aplicarUnidadeOficial(saldo, unidade);
  return saldo;
}

export async function consultarAdesoes(item: z.infer<typeof adesoesSchema>): Promise<SaldoAdesao> {
  const key = cacheKey(item);
  if (!item.revalidar) {
    const cached = await readCached(key);
    if (cached) return cached;
  }
  const running = inFlight.get(key);
  if (running) return running;
  const request = consultarSaldoSemCache(item).then(async saldo => {
    if (saldo.statusValidacao !== 'fallback_teto_legal') await writeCached(key, saldo);
    return saldo;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}
