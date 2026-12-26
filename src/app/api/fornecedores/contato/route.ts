import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { z } from 'zod';
import { fetchFornecedorContatoWithCache } from '@/lib/supplierData';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, 'contato', 300);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar o fornecedor.' }, { status: 401 });
    }
    const parsed = z.object({ cnpj: z.string().regex(/^\d{14}$/) }).safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'O fornecedor não possui CNPJ válido para consulta.' }, { status: 400 });
    const result = await fetchFornecedorContatoWithCache(parsed.data.cnpj);
    if (!result.contato) return NextResponse.json({ error: 'Não foi possível obter o contato deste fornecedor.' }, {
      status: 502,
      headers: { 'X-Cache': result.cacheStatus, 'Cache-Control': 'no-store' },
    });
    return NextResponse.json({ contato: result.contato }, {
      headers: { 'X-Cache': result.cacheStatus, 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar contato:', error);
    return NextResponse.json({ error: 'Não foi possível consultar o fornecedor agora.' }, {
      status: 502,
      headers: { 'X-Cache': 'MISS', 'Cache-Control': 'no-store' },
    });
  }
}
