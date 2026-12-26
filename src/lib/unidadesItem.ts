/**
 * @module lib/unidadesItem
 * Unidades gerenciadora/participantes do item e quantitativo por unidade.
 */
import { z } from 'zod';
import { readPersistentCache, writePersistentCache } from './persistentCache';
import { createRequestLimiter } from './requestLimiter';

export const unidadesQuerySchema = z.object({
  numeroAta: z.string().regex(/^\d{1,10}\/\d{4}$/),
  unidadeGerenciadora: z.string().regex(/^\d{1,12}$/),
  numeroItem: z.string().regex(/^\d{1,10}$/),
});

export interface UnidadeItem {
  codigoUnidade: string;
  nomeUnidade: string;
  tipoUnidade: string;
  quantidadeRegistrada: number | null;
}

const limiter = createRequestLimiter(2);

/** Unidades gerenciadora/participantes do item e o quantitativo de cada uma. */
export async function consultarUnidadesItem(
  query: z.infer<typeof unidadesQuerySchema>,
  signal?: AbortSignal,
): Promise<UnidadeItem[]> {
  const cacheKey = [query.numeroAta, query.unidadeGerenciadora, query.numeroItem].join('|');
  const cached = await readPersistentCache<UnidadeItem[]>('unidades-item', cacheKey);
  if (cached) return cached;
  const unidades: UnidadeItem[] = [];
  const size = 500;
  let page = 1;
  let totalPages = 1;
  while (page <= Math.min(totalPages, 10)) {
    const params = new URLSearchParams({
      numeroAta: query.numeroAta,
      unidadeGerenciadora: query.unidadeGerenciadora,
      numeroItem: query.numeroItem,
      pagina: String(page),
      tamanhoPagina: String(size),
    });
    const data = await limiter(async () => {
      const response = await fetch(`https://dadosabertos.compras.gov.br/modulo-arp/3_consultarUnidadesItem?${params}`, {
        headers: { Accept: 'application/json' },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
        cache: 'no-store',
      });
      if (response.status === 404) return { resultado: [], totalPaginas: 0, totalRegistros: 0 };
      if (!response.ok) throw new Error(`Portal retornou HTTP ${response.status}`);
      return response.json() as Promise<{ resultado?: Array<Record<string, unknown>>; totalPaginas?: number; totalRegistros?: number }>;
    });
    const resultado = Array.isArray(data.resultado) ? data.resultado : [];
    totalPages = Math.max(data.totalPaginas || 0, Math.ceil((data.totalRegistros || 0) / size));
    for (const row of resultado) {
      unidades.push({
        codigoUnidade: String(row.codigoUnidade ?? ''),
        nomeUnidade: String(row.nomeUnidade ?? ''),
        tipoUnidade: String(row.tipoUnidade ?? ''),
        quantidadeRegistrada: typeof row.quantidadeRegistrada === 'number' ? row.quantidadeRegistrada : null,
      });
    }
    if (resultado.length === 0) break;
    page++;
  }
  await writePersistentCache('unidades-item', cacheKey, unidades, 2 * 60 * 60 * 1000);
  return unidades;
}
