/**
 * @fileoverview Route Handler `POST /api/atas/buscar` — Pesquisa itens de Atas de Registro de Preços.
 *
 * @module app/api/atas/buscar/route
 * @description Contrato HTTP:
 * - **Auth**: Obrigatória via JWT NextAuth (`401` se ausente).
 * - **Body**: JSON validado por `searchSchema` (`400` se inválido).
 * - **Response 200**: `{ items: ARPItem[], total: number }`.
 * - **Response 500**: Erro genérico sem vazamento de stack trace.
 */
import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { ARPSearchError, fetchARPItemsWithCache } from '@/lib/api';
import { buscarNaBaseLocal } from '@/lib/sqliteIndex';
import { getDefaultDateRange } from '@/lib/referenceDate';
import { getReferenceDate } from '@/lib/serverReferenceDate';
import { SearchFilters } from '@/types';
import { searchSchema } from '@/lib/validation';
import { getServerAccessToken } from '@/lib/serverAuth';
import { isLocalDesktopRequest } from '@/lib/localMode';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Executa a pesquisa de itens ARP no portal Compras.gov.br com filtros validados.
 *
 * @param {NextRequest} req - Requisição POST contendo `SearchFilters` em JSON
 * @returns {Promise<NextResponse>} Resposta JSON `{ items, total }` ou erro HTTP
 */
export async function POST(req: NextRequest) {
  try {
    enforceRateLimit(req, 'buscar', 60);
    const local = isLocalDesktopRequest(req);
    if (!local && !(await getServerAccessToken(req))) return NextResponse.json({ error: 'Faça login para pesquisar atas.' }, { status: 401 });
    const parsed = searchSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) return NextResponse.json({ error: 'Dados de pesquisa inválidos.' }, { status: 400 });
    const { codigoPdm, codigoCatmat, codigoUnidadeGerenciadoraFiltro, palavraChave, tipoItem, niFornecedor, codigoModalidadeCompra, numeroCompra, uf, esfera, dataVigenciaInicialMin, dataVigenciaInicialMax, dataVigenciaFinalMin, dataVigenciaFinalMax, apenasVigentesHoje, fonte, pagina, tamanhoPagina } = parsed.data;

    // Valores padrão para datas se não informadas
    let referenceDate: string;
    try {
      referenceDate = await getReferenceDate(req.signal);
    } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Não foi possível confirmar a data atual.' }, { status: 503 });
    }
    const { min, max } = getDefaultDateRange(referenceDate);
    
    const filters: SearchFilters = {
      codigoPdm,
      codigoCatmat,
      codigoUnidadeGerenciadoraFiltro,
      palavraChave,
      tipoItem,
      niFornecedor,
      codigoModalidadeCompra,
      numeroCompra,
      uf,
      esfera,
      dataVigenciaInicialMin: dataVigenciaInicialMin || min,
      dataVigenciaInicialMax: dataVigenciaInicialMax || max,
      dataVigenciaFinalMin,
      dataVigenciaFinalMax,
      apenasVigentesHoje: apenasVigentesHoje !== false,
      fonte,
      pagina,
      tamanhoPagina,
    };

    if (filters.dataVigenciaInicialMin && filters.dataVigenciaInicialMax && filters.dataVigenciaInicialMin > filters.dataVigenciaInicialMax) {
      return NextResponse.json({ error: 'A data inicial não pode ser posterior à data final.' }, { status: 400 });
    }
    if (dataVigenciaFinalMin && dataVigenciaFinalMax && dataVigenciaFinalMin > dataVigenciaFinalMax) {
      return NextResponse.json({ error: 'A validade mínima não pode ser posterior à máxima.' }, { status: 400 });
    }
    if (fonte === 'base-csv') {
      const result = await buscarNaBaseLocal(filters, referenceDate);
      return NextResponse.json({ ...result, referenceDate }, { headers: { 'Cache-Control': 'no-store' } });
    }
    try {
      const { result, cacheStatus } = await fetchARPItemsWithCache(filters, { local, signal: req.signal, referenceDate });
      return NextResponse.json({ ...result, referenceDate }, {
        headers: { 'X-Cache': cacheStatus, 'Cache-Control': 'no-store' },
      });
    } catch (error) {
      // API fora do ar ou lenta: responde pela base local CSV oficial,
      // declarando a fonte e a data da base em vez de falhar a pesquisa.
      try {
        const result = await buscarNaBaseLocal(filters, referenceDate);
        return NextResponse.json({ ...result, referenceDate, apiIndisponivel: true }, {
          headers: { 'Cache-Control': 'no-store' },
        });
      } catch {
        throw error;
      }
    }
  } catch (error: unknown) {
    if (error instanceof ARPSearchError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Erro na API de busca ARP:', error);
    return NextResponse.json(
      { error: 'Não foi possível consultar o Portal de Compras agora. Tente novamente.' },
      { status: 500 }
    );
  }
}