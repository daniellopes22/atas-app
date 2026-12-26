import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { adesoesSchema, consultarAdesoes } from '@/lib/adesoes';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, 'adesoes', 600);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar adesões.' }, { status: 401 });
    }
    const parsed = adesoesSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'Dados insuficientes para consultar adesões.' }, { status: 400 });
    return NextResponse.json({ saldo: await consultarAdesoes(parsed.data) });
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar adesões:', error);
    return NextResponse.json({ error: 'Não foi possível confirmar as adesões. Consulte o órgão gerenciador.' }, { status: 502 });
  }
}
