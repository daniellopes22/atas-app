import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';
import { consultarUnidadesItem, unidadesQuerySchema } from '@/lib/unidadesItem';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, 'unidades', 300);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar as unidades do item.' }, { status: 401 });
    }
    const parsed = unidadesQuerySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'Informe ata, unidade gerenciadora e item.' }, { status: 400 });
    const unidades = await consultarUnidadesItem(parsed.data, request.signal);
    return NextResponse.json({ unidades });
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar unidades do item:', error);
    return NextResponse.json({ error: 'Não foi possível consultar as unidades do item agora.' }, { status: 502 });
  }
}
