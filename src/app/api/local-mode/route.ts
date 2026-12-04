import { NextRequest, NextResponse } from 'next/server';
import { isLocalDesktopHost } from '@/lib/localMode';

export function GET(request: NextRequest) {
  return NextResponse.json({ enabled: isLocalDesktopHost(request) }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
