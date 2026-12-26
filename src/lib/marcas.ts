/**
 * @module lib/marcas
 * Marca/modelo do item na pesquisa de preços, casando compra, item e fornecedor.
 */
import axios from 'axios';
import { z } from 'zod';

export const marcaQuerySchema = z.object({
  idCompra: z.string().regex(/^\d{17}$/),
  numeroItem: z.string().regex(/^\d{1,5}$/).refine(value => Number(value) > 0),
  codigoCatmat: z.string().regex(/^\d{1,10}$/).refine(value => Number(value) > 0),
  niFornecedor: z.string().regex(/^(?:\d{11}|\d{14})$/),
});

export type MarcaQuery = z.infer<typeof marcaQuerySchema>;

const responseSchema = z.object({
  resultado: z.array(z.object({
    idCompraItem: z.string().nullable().optional(),
    numeroItemCompra: z.number().int().nullable().optional(),
    codigoItemCatalogo: z.number().int().nullable().optional(),
    niFornecedor: z.string().nullable().optional(),
    marca: z.string().nullable().optional(),
  }).passthrough()),
  totalRegistros: z.number().int().nonnegative(),
  totalPaginas: z.number().int().nonnegative(),
});

export async function consultarMarca(query: MarcaQuery, signal?: AbortSignal): Promise<{ marca: string | null; situacao: 'encontrada' | 'nao_encontrada' | 'ambiguo' }> {
  const expectedItem = query.idCompra + query.numeroItem.padStart(5, '0');
  const brands = new Map<string, string>();
  const size = 100;
  const maxPages = 5;
  let page = 1;
  let totalPages = 1;
  let expectedTotal: number | undefined;
  let received = 0;
  const paginasVistas = new Set<string>();
  while (page <= totalPages) {
    const response = await axios.get('https://dadosabertos.compras.gov.br/modulo-pesquisa-preco/1_consultarMaterial', {
      params: { pagina: page, tamanhoPagina: size, tipo: 'codigoItemCatalogo', codigo: query.codigoCatmat, idCompra: query.idCompra },
      timeout: 20_000,
      signal,
    });
    const data = responseSchema.parse(response.data);
    if (expectedTotal !== undefined && expectedTotal !== data.totalRegistros) throw new Error('Os resultados de preços mudaram durante a consulta.');
    expectedTotal = data.totalRegistros;
    totalPages = Math.max(data.totalPaginas, Math.ceil(data.totalRegistros / size));
    if (totalPages > maxPages) throw new Error('A consulta de marca retornou páginas demais para confirmar o resultado.');
    const assinatura = JSON.stringify(data.resultado);
    if (data.resultado.length > 0 && paginasVistas.has(assinatura)) {
      throw new Error('A consulta de marca retornou dados incompletos.');
    }
    paginasVistas.add(assinatura);
    received += data.resultado.length;
    for (const row of data.resultado) {
      if (row.idCompraItem !== expectedItem ||
          row.numeroItemCompra !== Number(query.numeroItem) ||
          row.codigoItemCatalogo !== Number(query.codigoCatmat) ||
          row.niFornecedor !== query.niFornecedor) continue;
      const brand = row.marca?.trim();
      if (brand) brands.set(brand.toLocaleLowerCase('pt-BR'), brand);
    }
    page++;
  }
  if (received !== expectedTotal) throw new Error('A consulta de marca retornou dados incompletos.');
  if (brands.size > 1) return { marca: null, situacao: 'ambiguo' };
  const marca = brands.values().next().value;
  return marca ? { marca, situacao: 'encontrada' } : { marca: null, situacao: 'nao_encontrada' };
}
