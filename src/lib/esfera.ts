/**
 * @module lib/esfera
 * Identificação da esfera (federal/estadual/municipal) da unidade gerenciadora.
 */
import axios from 'axios';
import { createRequestLimiter } from './requestLimiter';

export type Esfera = 'F' | 'E' | 'M';

const withSlot = createRequestLimiter(2);
const cache = new Map<string, { expires: number; esfera: Esfera | undefined }>();
const inFlight = new Map<string, Promise<Esfera | undefined>>();

function normalizeCode(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

async function consultarCadastro(path: string, params: Record<string, string>) {
  const response = await withSlot(() => axios.get<{ resultado: unknown[] }>(
    `https://dadosabertos.compras.gov.br/modulo-uasg/${path}`,
    { params, timeout: 10_000, headers: { Accept: 'application/json' } },
  ));
  if (!Array.isArray(response.data?.resultado)) throw new Error('Resposta inválida do cadastro de órgãos.');
  return response.data.resultado;
}

async function consultarEsferaSemCache(uasg: string): Promise<Esfera | undefined> {
  for (const status of ['true', 'false']) {
    const unidades = await consultarCadastro('1_consultarUasg', { codigoUasg: uasg, statusUasg: status });
    const unidade = unidades.find((entry): entry is { codigoUasg: string | number; codigoOrgao: number | string } =>
      typeof entry === 'object' && entry !== null && 'codigoUasg' in entry &&
      normalizeCode(entry.codigoUasg) === normalizeCode(uasg) &&
      'codigoOrgao' in entry && Number(entry.codigoOrgao) > 0);
    if (!unidade) continue;
    for (const orgaoStatus of ['true', 'false']) {
      const orgaos = await consultarCadastro('2_consultarOrgao', {
        codigoOrgao: String(unidade.codigoOrgao), statusOrgao: orgaoStatus,
      });
      const orgao = orgaos.find((entry): entry is { codigoOrgao: number | string; esfera: Esfera } =>
        typeof entry === 'object' && entry !== null && 'codigoOrgao' in entry &&
        normalizeCode(entry.codigoOrgao) === normalizeCode(unidade.codigoOrgao) &&
        'esfera' in entry && (entry.esfera === 'F' || entry.esfera === 'E' || entry.esfera === 'M'));
      if (orgao) return orgao.esfera;
    }
    return undefined;
  }
  return undefined;
}

export async function consultarEsfera(uasg: string): Promise<Esfera | undefined> {
  if (!/^\d{1,12}$/.test(uasg)) return undefined;
  const key = normalizeCode(uasg);
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.esfera;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = consultarEsferaSemCache(uasg).then(esfera => {
    if (cache.size >= 5000 && !cache.has(key)) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    // Esfera confirmada vale por 24h; "não confirmada" só 10 min, para não
    // esconder o item por um dia por causa de uma resposta vazia transitória.
    cache.set(key, { esfera, expires: Date.now() + (esfera ? 24 * 60 : 10) * 60 * 1000 });
    return esfera;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}
