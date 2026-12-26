/**
 * @module lib/precoPraticado
 * Preços praticados do mesmo CATMAT/CATSER para comparar com o valor da ata.
 */
import axios from 'axios';
import { z } from 'zod';
import { readPersistentCache, writePersistentCache } from './persistentCache';
import { createRequestLimiter } from './requestLimiter';

export const precoQuerySchema = z.object({
  codigoItemCatalogo: z.string().regex(/^\d{1,10}$/).refine(value => Number(value) > 0),
  tipo: z.enum(['material', 'servico']).default('material'),
});

export interface PrecoPraticado {
  quantidadeAmostras: number;
  mediana: number | null;
  media: number | null;
  menor: number | null;
  maior: number | null;
  parcial: boolean;
}

export function calcularEstatisticasPreco(precos: number[], parcial = false): PrecoPraticado {
  const validos = precos.filter(preco => Number.isFinite(preco) && preco > 0).sort((a, b) => a - b);
  if (validos.length === 0) {
    return { quantidadeAmostras: 0, mediana: null, media: null, menor: null, maior: null, parcial };
  }
  const meio = Math.floor(validos.length / 2);
  const mediana = validos.length % 2 === 1 ? validos[meio] : (validos[meio - 1] + validos[meio]) / 2;
  return {
    quantidadeAmostras: validos.length,
    mediana,
    media: validos.reduce((total, preco) => total + preco, 0) / validos.length,
    menor: validos[0],
    maior: validos[validos.length - 1],
    parcial,
  };
}

const responseSchema = z.object({
  resultado: z.array(z.object({ precoUnitario: z.number().nullable().optional() }).passthrough()),
  totalRegistros: z.number().int().nonnegative(),
  totalPaginas: z.number().int().nonnegative(),
});

const limiter = createRequestLimiter(2);

/**
 * Preços praticados do mesmo código de catálogo na pesquisa de preços do
 * Compras.gov.br, para comparar com o valor registrado na ata.
 */
export async function consultarPrecoPraticado(
  query: z.infer<typeof precoQuerySchema>,
  signal?: AbortSignal,
): Promise<PrecoPraticado> {
  const cacheKey = `${query.tipo}|${query.codigoItemCatalogo}`;
  const cached = await readPersistentCache<PrecoPraticado>('preco-praticado', cacheKey);
  if (cached) return cached;
  const endpoint = query.tipo === 'servico'
    ? 'https://dadosabertos.compras.gov.br/modulo-pesquisa-preco/3_consultarServico'
    : 'https://dadosabertos.compras.gov.br/modulo-pesquisa-preco/1_consultarMaterial';
  const precos: number[] = [];
  const size = 500;
  const maxPages = 5;
  let page = 1;
  let totalPages = 1;
  const paginasVistas = new Set<string>();
  while (page <= Math.min(totalPages, maxPages)) {
    const data = await limiter(async () => {
      const response = await axios.get(endpoint, {
        params: { pagina: page, tamanhoPagina: size, tipo: 'codigoItemCatalogo', codigo: query.codigoItemCatalogo },
        timeout: 20_000,
        signal,
      });
      return responseSchema.parse(response.data);
    });
    totalPages = Math.max(data.totalPaginas, Math.ceil(data.totalRegistros / size));
    const assinatura = JSON.stringify(data.resultado);
    if (data.resultado.length > 0 && paginasVistas.has(assinatura)) break;
    paginasVistas.add(assinatura);
    for (const row of data.resultado) {
      if (typeof row.precoUnitario === 'number') precos.push(row.precoUnitario);
    }
    page++;
  }
  const resultado = calcularEstatisticasPreco(precos, totalPages > maxPages);
  await writePersistentCache('preco-praticado', cacheKey, resultado, 6 * 60 * 60 * 1000);
  return resultado;
}
