/**
 * @module lib/complianceApi
 * Triagem de regularidade do fornecedor (TCU/CEIS/CNEP) com cache e honestidade de fonte.
 */
import { sanitizeCnpj } from './certidoes-links';
import { createRequestLimiter } from './requestLimiter';
import { z } from 'zod';
import { readPersistentCacheEntry, writePersistentCache } from './persistentCache';
import { consultarSancoesBase } from './sancoesBase';

export type SituacaoConsulta = 'encontrado' | 'sem_registros' | 'indisponivel' | 'nao_configurado';

export interface ConsultaRegularidade {
  situacao: SituacaoConsulta;
  detalhes: string[];
}

export interface RegularidadeFornecedor {
  receita: ConsultaRegularidade;
  cadastro: ConsultaRegularidade;
  tcu: ConsultaRegularidade;
  ceis: ConsultaRegularidade;
  cnep: ConsultaRegularidade;
}

const cache = new Map<string, { expires: number; value: ConsultaRegularidade }>();
const inFlight = new Map<string, Promise<ConsultaRegularidade>>();
const sourceLimiters = new Map<string, ReturnType<typeof createRequestLimiter>>();
const TTL = 6 * 60 * 60 * 1000;
const consultaSchema = z.object({
  situacao: z.enum(['encontrado', 'sem_registros', 'indisponivel', 'nao_configurado']),
  detalhes: z.array(z.string().max(300)).max(20),
});

function registro(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Resposta inesperada');
  return value as Record<string, unknown>;
}

function texto(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 300) : undefined;
}

async function json(url: string, init?: RequestInit): Promise<unknown> {
  const host = new URL(url).hostname;
  let withSlot = sourceLimiters.get(host);
  if (!withSlot) {
    withSlot = createRequestLimiter(2);
    sourceLimiters.set(host, withSlot);
  }
  for (let attempt = 0; ; attempt++) {
    const response = await withSlot(async () => {
      const result = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000), cache: 'no-store' });
      if (result.ok) return { status: result.status, ok: true, data: await result.json() };
      await result.body?.cancel();
      return { status: result.status, ok: false };
    });
    if (response.ok) return response.data;
    if (![429, 503].includes(response.status) || attempt >= 2) throw new Error(`Consulta retornou ${response.status}`);
    await new Promise(resolve => setTimeout(resolve, 400 * (2 ** attempt)));
  }
}

async function consultarFonte(key: string, revalidar: boolean, consulta: () => Promise<ConsultaRegularidade>): Promise<ConsultaRegularidade> {
  const saved = cache.get(key);
  if (!revalidar && saved && saved.expires > Date.now()) return saved.value;
  if (saved) cache.delete(key);
  if (!revalidar) {
    const diskEntry = await readPersistentCacheEntry<unknown>('regularidade', key);
    const diskValue = consultaSchema.safeParse(diskEntry?.value);
    if (diskEntry && diskValue.success && diskValue.data.situacao !== 'indisponivel') {
      cache.set(key, { value: diskValue.data, expires: diskEntry.expiresAt });
      return diskValue.data;
    }
  }
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = (async () => {
    try {
      const value = await consulta();
      if (value.situacao === 'indisponivel') return value;
      if (cache.size >= 500) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, { value, expires: Date.now() + TTL });
      await writePersistentCache('regularidade', key, value, TTL);
      return value;
    } catch (error) {
      console.error(`Falha na consulta de regularidade (${key.split(':')[0]}):`, error);
      return { situacao: 'indisponivel' as const, detalhes: ['Não foi possível consultar esta fonte. Tente novamente.'] };
    }
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

async function receita(cnpj: string): Promise<ConsultaRegularidade> {
  const data = registro(await json(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'atas-app/0.1 (consulta cadastral)' },
  }));
  if (String(data.cnpj ?? '').replace(/\D/g, '') !== cnpj) throw new Error('CNPJ divergente');
  const situacao = texto(data.descricao_situacao_cadastral);
  return { situacao: 'encontrado', detalhes: [`Situação cadastral: ${situacao || 'não informada'}.`] };
}

async function cadastro(cnpj: string): Promise<ConsultaRegularidade> {
  const params = new URLSearchParams({ cnpj, ativo: 'true', pagina: '1', tamanhoPagina: '10' });
  const data = registro(await json(`https://dadosabertos.compras.gov.br/modulo-fornecedor/1_consultarFornecedor?${params}`));
  if (!Array.isArray(data.resultado)) throw new Error('Lista de fornecedores ausente');
  if (data.resultado.length === 0) return { situacao: 'sem_registros', detalhes: ['Cadastro no SICAF: não localizado cadastro ativo para este CNPJ nesta consulta. Confira no portal do SICAF.'] };
  const found = data.resultado.map(registro).find(entry => String(entry.cnpj ?? '').replace(/\D/g, '') === cnpj);
  if (!found) throw new Error('CNPJ divergente');
  const habilitado = typeof found.habilitadoLicitar === 'boolean'
    ? found.habilitadoLicitar ? 'Habilitado para licitar: sim.' : 'Habilitado para licitar: não.'
    : 'Habilitação para licitar não informada.';
  const status = texto(found.statusHabilitacaoGeral);
  return { situacao: 'encontrado', detalhes: ['Cadastro no SICAF: sim, cadastro ativo localizado no Compras.gov.br.', habilitado, ...(status ? [`Situação de habilitação informada: ${status}.`] : [])] };
}

async function tcu(cnpj: string): Promise<ConsultaRegularidade> {
  const formatado = cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  const data = await json('https://certidoes.apps.tcu.gov.br/api/publico/responsaveis-inidoneos', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ cnpj: formatado }),
  });
  if (!Array.isArray(data)) throw new Error('Lista de inidôneos ausente');
  if (data.some(value => String(registro(value).numeroRegistro ?? '').replace(/\D/g, '') !== cnpj)) throw new Error('CNPJ divergente');
  return data.length
    ? { situacao: 'encontrado', detalhes: ['Há registros de licitantes inidôneos do TCU. Confira a situação e a vigência no portal oficial.'] }
    : { situacao: 'sem_registros', detalhes: ['Nenhum registro de licitante inidôneo do TCU encontrado nesta consulta.'] };
}

async function sancoes(cnpj: string, tipo: 'ceis' | 'cnep', key: string): Promise<ConsultaRegularidade> {
  const params = new URLSearchParams({ codigoSancionado: cnpj, pagina: '1' });
  const data = await json(`https://api.portaldatransparencia.gov.br/api-de-dados/${tipo}?${params}`, {
    headers: { 'chave-api-dados': key, Accept: 'application/json' },
  });
  if (!Array.isArray(data)) throw new Error('Lista de sanções ausente');
  for (const value of data) {
    const item = registro(value);
    const sancionado = item.sancionado ? registro(item.sancionado) : {};
    const pessoa = item.pessoa ? registro(item.pessoa) : {};
    const documento = String(sancionado.codigoFormatado ?? pessoa.cnpjFormatado ?? '').replace(/\D/g, '');
    if (documento !== cnpj) throw new Error('CNPJ divergente ou ausente');
  }
  return data.length
    ? { situacao: 'encontrado', detalhes: [`Há registros no ${tipo.toUpperCase()}. Confira a situação e a vigência no Portal da Transparência.`] }
    : { situacao: 'sem_registros', detalhes: [`Nenhum registro no ${tipo.toUpperCase()} encontrado nesta consulta.`] };
}

export async function consultarRegularidade(ni: string, revalidar = false): Promise<RegularidadeFornecedor> {
  const cnpj = sanitizeCnpj(ni);
  const key = process.env.PORTAL_TRANSPARENCIA_API_KEY?.trim();
  // Sem chave da API, CEIS/CNEP vêm da base mensal oficial (download).
  const [rfb, fornecedor, resultadoTcu, ceis, cnep] = await Promise.all([
    consultarFonte(`receita:${cnpj}`, revalidar, () => receita(cnpj)),
    consultarFonte(`cadastro:${cnpj}`, revalidar, () => cadastro(cnpj)),
    consultarFonte(`tcu:${cnpj}`, revalidar, () => tcu(cnpj)),
    consultarFonte(`ceis:${cnpj}`, revalidar, () => key ? sancoes(cnpj, 'ceis', key) : consultarSancoesBase('ceis', cnpj)),
    consultarFonte(`cnep:${cnpj}`, revalidar, () => key ? sancoes(cnpj, 'cnep', key) : consultarSancoesBase('cnep', cnpj)),
  ]);
  return { receita: rfb, cadastro: fornecedor, tcu: resultadoTcu, ceis, cnep };
}
