import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { z } from 'zod';
import { getServerAccessToken } from '@/lib/serverAuth';
import { isLocalDesktopRequest } from '@/lib/localMode';

export const runtime = 'nodejs';
export const maxDuration = 60;

const requestSchema = z.object({
  numeroAta: z.string().trim().min(1).max(50),
  unidadeGerenciadora: z.string().regex(/^\d{1,12}$/),
  numeroItem: z.string().regex(/^\d{1,20}$/),
});
const pageSchema = z.object({
  resultado: z.array(z.object({
    numeroItem: z.string(),
    unidade: z.string().nullable().optional(),
    tipo: z.string().nullable().optional(),
    quantidadeEmpenhada: z.number().finite().nonnegative().nullable().optional(),
    saldoEmpenho: z.number().finite().nonnegative().nullable().optional(),
  })),
  totalRegistros: z.number().int().nonnegative(),
});

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, 'empenhos', 120);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar empenhos.' }, { status: 401 });
    }
    const parsed = requestSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'Dados insuficientes para consultar empenhos.' }, { status: 400 });
    const { numeroAta, unidadeGerenciadora, numeroItem } = parsed.data;
    const params = new URLSearchParams({ numeroAta, unidadeGerenciadora, tamanhoPagina: '500' });
    const normalize = (value: string) => value.replace(/^0+(?=\d)/, '');
    const registros: z.infer<typeof pageSchema>['resultado'] = [];
    let total: number | undefined;
    let count = 0;
    for (let pagina = 1; pagina <= 3; pagina++) {
      params.set('pagina', String(pagina));
      const response = await fetch(`https://dadosabertos.compras.gov.br/modulo-arp/4_consultarEmpenhosSaldoItem?${params}`, {
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000), cache: 'no-store',
      });
      if (!response.ok) throw new Error(`Consulta de empenhos retornou HTTP ${response.status}`);
      const data = pageSchema.parse(await response.json());
      if (total !== undefined && total !== data.totalRegistros) throw new Error('A lista de empenhos mudou durante a consulta.');
      total = data.totalRegistros;
      count += data.resultado.length;
      registros.push(...data.resultado.filter(row => normalize(row.numeroItem) === normalize(numeroItem)));
      if (count === total) return NextResponse.json({ registros });
      if (count > total || data.resultado.length === 0) throw new Error('A lista de empenhos está incompleta.');
    }
    throw new Error('Há empenhos demais para consultar de uma vez.');
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar empenhos:', error);
    return NextResponse.json({ error: 'Não foi possível consultar os empenhos completos. Tente novamente ou consulte o Portal.' }, { status: 502 });
  }
}
