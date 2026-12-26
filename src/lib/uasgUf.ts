/**
 * @module lib/uasgUf
 * UF da unidade gerenciadora a partir do cadastro de UASGs.
 */
import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequestLimiter } from './requestLimiter';

const responseSchema = z.object({
  resultado: z.array(z.object({ codigoUasg: z.union([z.string(), z.number()]) })),
  totalRegistros: z.number().int().nonnegative(),
});
const cache = new Map<string, { expires: number; codigos: Set<string> }>();
const withUasgSlot = createRequestLimiter(2);
const normalize = (code: string) => code.replace(/^0+(?=\d)/, '');

async function consultarPagina(params: URLSearchParams, signal?: AbortSignal): Promise<z.infer<typeof responseSchema>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await withUasgSlot(async () => {
      signal?.throwIfAborted();
      const response = await fetch(`https://dadosabertos.compras.gov.br/modulo-uasg/1_consultarUasg?${params}`, {
        headers: { Accept: 'application/json' },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
        cache: 'no-store',
      });
      return {
        status: response.status,
        data: response.ok ? responseSchema.parse(await response.json()) : undefined,
      };
    });
    if (result.data) return result.data;
    if (![429, 503].includes(result.status) || attempt === 2) {
      throw new Error(`Consulta de UASGs retornou HTTP ${result.status}`);
    }
    await delay(400 * (2 ** attempt), undefined, { signal });
  }
  throw new Error('Não foi possível consultar o cadastro de UASGs.');
}

export async function consultarUasgsUf(uf: string, signal?: AbortSignal): Promise<Set<string>> {
  const cached = cache.get(uf);
  if (cached && cached.expires > Date.now()) return cached.codigos;
  const codigos = new Set<string>();
  let total: number | undefined;
  let count = 0;
  for (let pagina = 1; pagina <= 2000; pagina++) {
    const params = new URLSearchParams({ siglaUf: uf, statusUasg: 'true', pagina: String(pagina) });
    const data = await consultarPagina(params, signal);
    if (total !== undefined && total !== data.totalRegistros) throw new Error('O cadastro de UASGs mudou durante a consulta.');
    total = data.totalRegistros;
    count += data.resultado.length;
    for (const unidade of data.resultado) codigos.add(normalize(String(unidade.codigoUasg)));
    if (count === total) {
      if (codigos.size !== count) throw new Error('O cadastro de UASGs contém registros repetidos.');
      cache.set(uf, { expires: Date.now() + 24 * 60 * 60 * 1000, codigos });
      return codigos;
    }
    if (count > total || data.resultado.length === 0) throw new Error('O cadastro de UASGs está incompleto.');
  }
  throw new Error('O cadastro de UASGs excedeu o limite de páginas.');
}

export function pertenceAUf(codigos: Set<string>, uasg: string): boolean {
  return /^\d+$/.test(uasg) && codigos.has(normalize(uasg));
}
