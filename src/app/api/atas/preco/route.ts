import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';
import { consultarPrecoPraticado, precoQuerySchema } from '@/lib/precoPraticado';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, 'preco', 120);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar preços praticados.' }, { status: 401 });
    }
    const parsed = precoQuerySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'Informe o código CATMAT/CATSER do item.' }, { status: 400 });
    const preco = await consultarPrecoPraticado(parsed.data, request.signal);
    return NextResponse.json({ preco });
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar preço praticado:', error);
    return NextResponse.json({ error: 'Não foi possível consultar os preços praticados agora.' }, { status: 502 });
  }
}
