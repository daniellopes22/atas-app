import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';
import { readPersistentCache, writePersistentCache } from '@/lib/persistentCache';

export const runtime = 'nodejs';

const querySchema = z.object({
  numeroControlePncpAta: z.string().regex(/^\d{14}-1-\d{1,10}\/\d{4}-\d{1,10}$/),
});

interface ObjetoAta {
  objeto: string;
  quantidadeItens: number | null;
  valorTotal: number | null;
  linkAtaPNCP: string;
  linkCompraPNCP: string;
}

export async function POST(request: NextRequest) {
  try {
    enforceRateLimit(request, 'objeto', 300);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar o objeto da ata.' }, { status: 401 });
    }
    const parsed = querySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'Informe o número de controle PNCP da ata.' }, { status: 400 });
    const cacheKey = parsed.data.numeroControlePncpAta;
    const cached = await readPersistentCache<ObjetoAta>('objeto-ata', cacheKey);
    if (cached) return NextResponse.json({ ata: cached });
    const params = new URLSearchParams({ numeroControlePncpAta: cacheKey });
    const response = await fetch(`https://dadosabertos.compras.gov.br/modulo-arp/1.1_consultarARP_Id?${params}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Portal retornou HTTP ${response.status}`);
    const data = await response.json() as { resultado?: Array<Record<string, unknown>> };
    const row = Array.isArray(data.resultado) ? data.resultado[0] : undefined;
    if (!row) return NextResponse.json({ error: 'Ata não localizada na fonte.' }, { status: 404 });
    const ata: ObjetoAta = {
      objeto: typeof row.objeto === 'string' ? row.objeto : '',
      quantidadeItens: typeof row.quantidadeItens === 'number' ? row.quantidadeItens : null,
      valorTotal: typeof row.valorTotal === 'number' ? row.valorTotal : null,
      linkAtaPNCP: typeof row.linkAtaPNCP === 'string' && row.linkAtaPNCP.startsWith('https://pncp.gov.br/') ? row.linkAtaPNCP : '',
      linkCompraPNCP: typeof row.linkCompraPNCP === 'string' && row.linkCompraPNCP.startsWith('https://pncp.gov.br/') ? row.linkCompraPNCP : '',
    };
    await writePersistentCache('objeto-ata', cacheKey, ata, 24 * 60 * 60 * 1000);
    return NextResponse.json({ ata });
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar objeto da ata:', error);
    return NextResponse.json({ error: 'Não foi possível consultar o objeto da ata agora.' }, { status: 502 });
  }
}
