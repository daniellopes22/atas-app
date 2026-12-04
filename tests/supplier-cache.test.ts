import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/fornecedores/contato/route';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('cache de contato de fornecedor', () => {
  it('deduplica consultas simultâneas e informa HIT/MISS na rota', async () => {
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    vi.stubEnv('VERCEL', '1');
    const cnpj = `9${String(Date.now()).slice(-13)}`;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      await new Promise(resolve => setTimeout(resolve, 10));
      const url = String(input);
      if (url.includes('brasilapi.com.br')) {
        return Response.json({ cnpj, razao_social: 'Fornecedor de teste', email: 'teste@example.invalid' });
      }
      return Response.json({ resultado: [{ cnpj, nomeRazaoSocialFornecedor: 'Fornecedor de teste', porteEmpresaNome: 'ME' }] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const request = () => POST(new NextRequest('http://localhost:3000/api/fornecedores/contato', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json' },
      body: JSON.stringify({ cnpj }),
    }));

    const responses = await Promise.all([request(), request(), request()]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(responses.map(response => response.headers.get('X-Cache')).sort()).toEqual(['HIT', 'HIT', 'MISS']);
    expect(responses.every(response => response.status === 200)).toBe(true);

    const cachedResponse = await request();
    expect(cachedResponse.headers.get('X-Cache')).toBe('HIT');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
