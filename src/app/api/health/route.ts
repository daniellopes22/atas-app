import { NextResponse } from 'next/server';
import { getProviderAvailability } from '@/lib/providerConfig';
import { getCacheStorageStatus } from '@/lib/persistentCache';

export const runtime = 'nodejs';
export const maxDuration = 15;

interface SourceHealth {
  status: 'operational' | 'degraded';
  latencyMs: number;
  httpStatus?: number;
}

async function probe(url: string): Promise<SourceHealth> {
  const startedAt = Date.now();
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
      cache: 'no-store',
    });
    await response.body?.cancel();
    return {
      status: response.ok ? 'operational' : 'degraded',
      latencyMs: Date.now() - startedAt,
      httpStatus: response.status,
    };
  } catch {
    return { status: 'degraded', latencyMs: Date.now() - startedAt };
  }
}

export async function GET() {
  const comprasParams = new URLSearchParams({
    dataVigenciaInicialMin: '2020-01-01',
    dataVigenciaInicialMax: '2030-12-31',
    pagina: '1',
    tamanhoPagina: '1',
  });
  const [comprasGov, brasilApi, cache] = await Promise.all([
    probe(`https://dadosabertos.compras.gov.br/modulo-arp/2_consultarARPItem?${comprasParams}`),
    probe('https://brasilapi.com.br/api/cep/v1/01001000'),
    getCacheStorageStatus(),
  ]);
  const providers = getProviderAvailability();
  const status = comprasGov.status === 'operational' && brasilApi.status === 'operational' ? 'ok' : 'degraded';
  const memory = process.memoryUsage();

  return NextResponse.json({
    status,
    service: 'atas-app',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '0.1.0',
    sources: { comprasGov, brasilApi },
    cloudProviders: {
      google: providers.google,
      microsoft: providers.microsoft,
      mode: providers.google || providers.microsoft ? 'local_and_cloud' : 'local_export_only',
    },
    processMemoryMb: {
      resident: Math.round(memory.rss / 1024 / 1024),
      heapUsed: Math.round(memory.heapUsed / 1024 / 1024),
    },
    localCache: cache,
  }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
