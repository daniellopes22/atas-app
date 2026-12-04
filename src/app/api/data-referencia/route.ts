import { NextResponse } from 'next/server';
import { getReferenceDate } from '@/lib/serverReferenceDate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    return NextResponse.json({ data: await getReferenceDate(request.signal) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Não foi possível confirmar a data atual.' }, { status: 503 });
  }
}
