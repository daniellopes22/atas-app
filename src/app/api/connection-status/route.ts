import { NextResponse } from 'next/server';
import { getProviderAvailability } from '@/lib/providerConfig';

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(getProviderAvailability(), { headers: { 'Cache-Control': 'no-store' } });
}
