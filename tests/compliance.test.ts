import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { consultarRegularidade } from '../src/lib/complianceApi';

vi.mock('../src/lib/sancoesBase', () => ({
  consultarSancoesBase: vi.fn(async () => ({ situacao: 'nao_configurado', detalhes: ['Base mensal indisponível no teste.'] })),
}));
import { POST } from '../src/app/api/fornecedores/regularidade/route';

vi.mock('../src/lib/serverAuth', () => ({ getServerAccessToken: vi.fn(async () => null) }));

const cnpj = '12345678000190';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('consulta de regularidade', () => {
  it('consulta fontes separadamente e não trata falhas como ausência de restrição', async () => {
    vi.stubEnv('PORTAL_TRANSPARENCIA_API_KEY', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('brasilapi')) {
        expect(init?.headers).toMatchObject({ 'User-Agent': 'atas-app/0.1 (consulta cadastral)' });
        return Response.json({ cnpj, descricao_situacao_cadastral: 'ATIVA' });
      }
      if (url.includes('modulo-fornecedor')) return Response.json({ resultado: [{ cnpj, ativo: true, habilitadoLicitar: false }] });
      return new Response(null, { status: 503 });
    }));
    const result = await consultarRegularidade(cnpj, true);
    expect(result.receita.detalhes).toContain('Situação cadastral: ATIVA.');
    expect(result.cadastro.detalhes).toContain('Habilitado para licitar: não.');
    expect(result.tcu.situacao).toBe('indisponivel');
    expect(result.ceis.situacao).toBe('nao_configurado');
    expect(result.cnep.situacao).toBe('nao_configurado');
  });

  it('usa filtros e chave somente no servidor e distingue registros de listas vazias', async () => {
    vi.stubEnv('PORTAL_TRANSPARENCIA_API_KEY', 'chave-teste');
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('brasilapi')) return Response.json({ cnpj, descricao_situacao_cadastral: 'ATIVA' });
      if (url.includes('modulo-fornecedor')) return Response.json({ resultado: [] });
      if (url.includes('responsaveis-inidoneos')) {
        expect(JSON.parse(String(init?.body))).toEqual({ cnpj: '12.345.678/0001-90' });
        return Response.json([{ numeroRegistro: '12.345.678/0001-90' }]);
      }
      expect(init?.headers).toMatchObject({ 'chave-api-dados': 'chave-teste' });
      expect(new URL(url).searchParams.get('codigoSancionado')).toBe(cnpj);
      return Response.json(url.includes('/ceis?') ? [{ sancionado: { codigoFormatado: '12.345.678/0001-90' } }] : []);
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await consultarRegularidade(cnpj, true);
    expect(result.cadastro.situacao).toBe('sem_registros');
    expect(result.tcu.situacao).toBe('encontrado');
    expect(result.ceis.situacao).toBe('encontrado');
    expect(result.cnep.situacao).toBe('sem_registros');
    expect(JSON.stringify(result)).not.toContain('chave-teste');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    await consultarRegularidade(cnpj);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    await consultarRegularidade(cnpj, true);
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('rejeita dados divergentes ou malformados e tenta novamente após falha', async () => {
    const cnpjFalha = '12345678000991';
    vi.stubEnv('PORTAL_TRANSPARENCIA_API_KEY', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('brasilapi')) return Response.json({ cnpj: '00000000000000', descricao_situacao_cadastral: 'ATIVA' });
      if (url.includes('modulo-fornecedor')) return Response.json({ resultado: null });
      return Response.json([{ numeroRegistro: '00.000.000/0000-00' }]);
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await consultarRegularidade(cnpjFalha, true);
    expect(result.receita.situacao).toBe('indisponivel');
    expect(result.cadastro.situacao).toBe('indisponivel');
    expect(result.tcu.situacao).toBe('indisponivel');
    await consultarRegularidade(cnpjFalha);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('repete respostas temporárias e aproveita consultas simultâneas do mesmo fornecedor', async () => {
    vi.stubEnv('PORTAL_TRANSPARENCIA_API_KEY', '');
    let tentativasTcu = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('brasilapi')) return Response.json({ cnpj, descricao_situacao_cadastral: 'ATIVA' });
      if (url.includes('modulo-fornecedor')) return Response.json({ resultado: [] });
      if (++tentativasTcu === 1) return new Response(null, { status: 429 });
      return Response.json([]);
    });
    vi.stubGlobal('fetch', fetchMock);
    const [primeiro, segundo] = await Promise.all([
      consultarRegularidade(cnpj, true),
      consultarRegularidade(cnpj, true),
    ]);
    expect(primeiro.tcu.situacao).toBe('sem_registros');
    expect(segundo).toEqual(primeiro);
    expect(tentativasTcu).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('limita consultas simultâneas por fonte sem impedir outras fontes', async () => {
    vi.stubEnv('PORTAL_TRANSPARENCIA_API_KEY', '');
    let active = 0;
    let maxActive = 0;
    let tcuConsultado = 0;
    let liberar!: () => void;
    const gate = new Promise<void>(resolve => { liberar = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('brasilapi')) {
        active++;
        maxActive = Math.max(maxActive, active);
        await gate;
        active--;
        return Response.json({ cnpj: url.split('/').pop(), descricao_situacao_cadastral: 'ATIVA' });
      }
      if (url.includes('modulo-fornecedor')) return Response.json({ resultado: [] });
      tcuConsultado++;
      return Response.json([]);
    }));
    const tasks = ['12345678000190', '12345678000191', '12345678000192'].map(value => consultarRegularidade(value, true));
    try {
      await vi.waitFor(() => {
        expect(active).toBe(2);
        expect(tcuConsultado).toBe(3);
      });
    } finally { liberar(); }
    await Promise.all(tasks);
    expect(maxActive).toBe(2);
  });

  it('protege a consulta e valida o CNPJ antes de consultar as fontes', async () => {
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = (origin: string, value: string) => new NextRequest('http://localhost:3000/api/fornecedores/regularidade', {
      method: 'POST', headers: { host: 'localhost:3000', origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cnpj: value }),
    });
    expect((await POST(request('https://outro.example', cnpj))).status).toBe(401);
    expect((await POST(request('http://localhost:3000', 'invalido'))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
