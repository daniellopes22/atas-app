import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('diagnóstico operacional', () => {
  async function loadGet() {
    vi.resetModules();
    return (await import('../src/app/api/health/route')).GET;
  }
  it('informa disponibilidade sem devolver valores secretos', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'configured-google-client');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-secret-must-not-leak');
    vi.stubEnv('AZURE_AD_CLIENT_ID', '');
    vi.stubEnv('AZURE_AD_CLIENT_SECRET', '');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ resultado: [] })));

    const response = await (await loadGet())();
    const body = await response.json();
    expect(body.status).toBe('ok');
    expect(body.sources.comprasGov.status).toBe('operational');
    expect(body.sources.brasilApi.status).toBe('operational');
    expect(body.cloudProviders).toMatchObject({ google: true, microsoft: false, mode: 'local_and_cloud' });
    expect(body.localCache).toEqual({ mode: 'memory', available: true });
    expect(JSON.stringify(body)).not.toContain('google-secret-must-not-leak');
  });

  it('indica degradação externa sem derrubar o diagnóstico', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('dadosabertos.compras.gov.br')) throw new Error('rede indisponível');
      return Response.json({});
    }));

    const response = await (await loadGet())();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.status).toBe('degraded');
    expect(body.sources.comprasGov.status).toBe('degraded');
    expect(body.sources.brasilApi.status).toBe('operational');
  });
});
