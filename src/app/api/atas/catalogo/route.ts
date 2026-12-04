import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';

export const runtime = 'nodejs';

const requestSchema = z.object({ termo: z.string().trim().min(2).max(160) });
const catalogSchema = z.object({
  resultado: z.array(z.object({
    codigoItem: z.number().int().nonnegative(),
    descricaoItem: z.string().nullable().optional(),
    codigoPdm: z.number().int().nonnegative().nullable().optional(),
    nomePdm: z.string().nullable().optional(),
  })),
  totalRegistros: z.number().int().nonnegative(),
});

export async function POST(request: NextRequest) {
  try {
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar o catálogo.' }, { status: 401 });
    }
    const parsed = requestSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: 'Informe pelo menos duas letras para consultar o catálogo.' }, { status: 400 });
    const params = new URLSearchParams({ descricaoItem: parsed.data.termo, statusItem: 'true', tamanhoPagina: '20', pagina: '1' });
    const response = await fetch(`https://dadosabertos.compras.gov.br/modulo-material/4_consultarItemMaterial?${params}`, {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000), cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Catálogo retornou HTTP ${response.status}`);
    const data = catalogSchema.parse(await response.json());
    return NextResponse.json(data);
  } catch (error) {
    console.error('Erro ao consultar catálogo de materiais:', error);
    return NextResponse.json({ error: 'Não foi possível consultar o catálogo de materiais agora.' }, { status: 502 });
  }
}
