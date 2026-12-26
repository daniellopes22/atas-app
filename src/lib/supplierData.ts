/**
 * @module lib/supplierData
 * Contato e dados cadastrais do fornecedor (BrasilAPI).
 */
import type { FornecedorContato } from '@/types';
import { createRequestLimiter } from './requestLimiter';
import { readPersistentCache, writePersistentCache } from './persistentCache';

const supplierCacheTtlMs = 24 * 60 * 60 * 1000;
const withRequestSlot = createRequestLimiter(3);
const inFlight = new Map<string, Promise<FornecedorContato | null>>();

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 500) : '';
}

function validContact(value: unknown, cnpj: string): FornecedorContato | null {
  const entry = record(value);
  if (!entry || entry.cnpj !== cnpj || typeof entry.razaoSocial !== 'string' ||
      typeof entry.email !== 'string' || typeof entry.telefone !== 'string') return null;
  return {
    cnpj,
    razaoSocial: entry.razaoSocial,
    email: entry.email,
    telefone: entry.telefone,
    ...(typeof entry.porteEmpresaNome === 'string' ? { porteEmpresaNome: entry.porteEmpresaNome } : {}),
    ...(typeof entry.naturezaJuridica === 'string' ? { naturezaJuridica: entry.naturezaJuridica } : {}),
  };
}

async function getJson(url: string): Promise<unknown> {
  return withRequestSlot(async () => {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Consulta de fornecedor retornou HTTP ${response.status}.`);
    }
    return response.json();
  });
}

async function loadContact(cnpj: string): Promise<{ contato: FornecedorContato | null; completo: boolean }> {
  const brasilSource = async (): Promise<FornecedorContato | null> => {
    const data = record(await getJson(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`));
    if (!data || String(data.cnpj ?? '').replace(/\D/g, '') !== cnpj) throw new Error('CNPJ divergente na BrasilAPI.');
    return {
      cnpj,
      razaoSocial: text(data.razao_social) || text(data.nome_fantasia),
      email: text(data.email),
      telefone: text(data.ddd_telefone_1) || text(data.telefone) || text(data.ddd_telefone),
    };
  };

  const comprasSource = async (): Promise<FornecedorContato | null> => {
    const params = new URLSearchParams({ cnpj, ativo: 'true', tamanhoPagina: '10' });
    const data = record(await getJson(`https://dadosabertos.compras.gov.br/modulo-fornecedor/1_consultarFornecedor?${params}`));
    if (!data || !Array.isArray(data.resultado)) throw new Error('Lista de fornecedores ausente.');
    const found = data.resultado.map(record).find(entry => String(entry?.cnpj ?? '').replace(/\D/g, '') === cnpj);
    if (!found) return null;
    return {
      cnpj,
      razaoSocial: text(found.nomeRazaoSocialFornecedor),
      email: text(found.email),
      telefone: text(found.telefone),
      porteEmpresaNome: text(found.porteEmpresaNome),
      naturezaJuridica: text(found.naturezaJuridicaNome),
    };
  };

  const [brasilResult, comprasResult] = await Promise.allSettled([brasilSource(), comprasSource()]);
  if (brasilResult.status === 'rejected') console.error('Erro ao consultar BrasilAPI:', brasilResult.reason);
  if (comprasResult.status === 'rejected') console.error('Erro ao consultar fornecedor no Compras.gov.br:', comprasResult.reason);
  const brasilContato = brasilResult.status === 'fulfilled' ? brasilResult.value : null;
  const comprasContato = comprasResult.status === 'fulfilled' ? comprasResult.value : null;
  if (!brasilContato && !comprasContato) return { contato: null, completo: false };
  const contato = {
    cnpj,
    razaoSocial: brasilContato?.razaoSocial || comprasContato?.razaoSocial || '',
    email: brasilContato?.email || comprasContato?.email || '',
    telefone: brasilContato?.telefone || comprasContato?.telefone || '',
    porteEmpresaNome: comprasContato?.porteEmpresaNome,
    naturezaJuridica: comprasContato?.naturezaJuridica,
  };
  const completo = brasilResult.status === 'fulfilled' && comprasResult.status === 'fulfilled';
  return { contato: contato.razaoSocial || contato.email || contato.telefone ? contato : null, completo };
}

export async function fetchFornecedorContatoWithCache(
  niFornecedor: string,
): Promise<{ contato: FornecedorContato | null; cacheStatus: 'HIT' | 'MISS' }> {
  const cnpj = niFornecedor.replace(/\D/g, '');
  if (cnpj.length !== 14) return { contato: null, cacheStatus: 'MISS' };

  const cached = validContact(await readPersistentCache<unknown>('fornecedores', cnpj), cnpj);
  if (cached) return { contato: cached, cacheStatus: 'HIT' };

  const pending = inFlight.get(cnpj);
  if (pending) return { contato: await pending, cacheStatus: 'HIT' };

  const request = loadContact(cnpj).then(async ({ contato, completo }) => {
    if (contato && completo) await writePersistentCache('fornecedores', cnpj, contato, supplierCacheTtlMs);
    return contato;
  }).finally(() => inFlight.delete(cnpj));
  inFlight.set(cnpj, request);
  return { contato: await request, cacheStatus: 'MISS' };
}

export async function fetchFornecedorContato(niFornecedor: string): Promise<FornecedorContato | null> {
  return (await fetchFornecedorContatoWithCache(niFornecedor)).contato;
}
