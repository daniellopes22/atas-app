import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { z } from 'zod';
import { consultarRegularidade } from '@/lib/complianceApi';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, 'regularidade', 120);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar o fornecedor.' }, { status: 401 });
    }
    const parsed = z.object({ cnpj: z.string().regex(/^\d{14}$/), revalidar: z.boolean().optional() }).safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'O fornecedor não possui CNPJ válido para consulta.' }, { status: 400 });
    return NextResponse.json({ regularidade: await consultarRegularidade(parsed.data.cnpj, parsed.data.revalidar) });
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar regularidade:', error);
    return NextResponse.json({ error: 'Não foi possível consultar a regularidade agora.' }, { status: 502 });
  }
}
