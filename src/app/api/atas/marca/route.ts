import { NextRequest, NextResponse } from 'next/server';
import { consultarMarca, marcaQuerySchema } from '@/lib/marcas';
import { isLocalDesktopRequest } from '@/lib/localMode';
import { getServerAccessToken } from '@/lib/serverAuth';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    if (!isLocalDesktopRequest(request) && !(await getServerAccessToken(request))) {
      return NextResponse.json({ error: 'Faça login para consultar a marca.' }, { status: 401 });
    }
    const parsed = marcaQuerySchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: 'A fonte da ata não informou os dados necessários para confirmar a marca.' }, { status: 400 });
    return NextResponse.json(await consultarMarca(parsed.data, request.signal));
  } catch (error) {
    console.error('Não foi possível consultar a marca da compra:', error);
    return NextResponse.json({ error: 'Não foi possível confirmar a marca na pesquisa de preços. Tente novamente.' }, { status: 502 });
  }
}
