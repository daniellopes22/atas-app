import { NextRequest, NextResponse } from 'next/server';
import { HttpGuardError, enforceRateLimit, readJsonBody } from '@/lib/httpGuard';
import { z } from 'zod';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';

export const runtime = 'nodejs';

const requestSchema = z.object({ termo: z.string().trim().min(2).max(160), tipo: z.enum(['material', 'servico']).optional() });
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
    enforceRateLimit(request, 'catalogo', 60);
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar o catálogo.' }, { status: 401 });
    }
    const parsed = requestSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return NextResponse.json({ error: 'Informe pelo menos duas letras para consultar o catálogo.' }, { status: 400 });
    if (parsed.data.tipo === 'servico') {
      // O catálogo de serviços (CATSER) não filtra por descrição na fonte:
      // varre páginas e filtra pelo nome do serviço.
      const termo = parsed.data.termo.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const encontrados: Array<{ codigoItem: number; descricaoItem: string }> = [];
      for (let pagina = 1; pagina <= 20 && encontrados.length < 20; pagina++) {
        const params = new URLSearchParams({ tamanhoPagina: '500', pagina: String(pagina) });
        const response = await fetch(`https://dadosabertos.compras.gov.br/modulo-servico/6_consultarItemServico?${params}`, {
          headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000), cache: 'no-store',
        });
        if (!response.ok) throw new Error(`Catálogo de serviços retornou HTTP ${response.status}`);
        const data = await response.json() as { resultado?: Array<{ codigoServico?: number; nomeServico?: string; statusServico?: boolean }> };
        const resultado = Array.isArray(data.resultado) ? data.resultado : [];
        if (resultado.length === 0) break;
        for (const entry of resultado) {
          const nome = (entry.nomeServico || '').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (entry.statusServico !== false && entry.codigoServico && nome.includes(termo)) {
            encontrados.push({ codigoItem: entry.codigoServico, descricaoItem: entry.nomeServico || '' });
            if (encontrados.length >= 20) break;
          }
        }
      }
      return NextResponse.json({ resultado: encontrados, totalRegistros: encontrados.length });
    }
    const params = new URLSearchParams({ descricaoItem: parsed.data.termo, statusItem: 'true', tamanhoPagina: '20', pagina: '1' });
    const response = await fetch(`https://dadosabertos.compras.gov.br/modulo-material/4_consultarItemMaterial?${params}`, {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000), cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Catálogo retornou HTTP ${response.status}`);
    const data = catalogSchema.parse(await response.json());
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao consultar catálogo de materiais:', error);
    return NextResponse.json({ error: 'Não foi possível consultar o catálogo de materiais agora.' }, { status: 502 });
  }
}
