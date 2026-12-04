import { NextRequest, NextResponse } from 'next/server';
import { isLocalDesktopRequest } from '@/lib/localMode';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (process.env.ATAS_DESKTOP_ALLOW_SHUTDOWN !== '1' ||
      process.env.HOSTNAME !== '127.0.0.1' ||
      !isLocalDesktopRequest(request)) {
    return NextResponse.json({ error: 'O encerramento está disponível somente no aplicativo local.' }, { status: 403 });
  }
  const response = NextResponse.json({ encerrando: true }, { headers: { 'Cache-Control': 'no-store' } });
  setTimeout(() => process.exit(0), 300);
  return response;
}
