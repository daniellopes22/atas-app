import { afterEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { NextRequest } from 'next/server';
import { fetchARPItems, fetchARPItemsWithCache } from '../src/lib/api';
import { addCalendarDays, dateFromHttpHeader, daysUntil, getDefaultValidityRange } from '../src/lib/referenceDate';
import { POST } from '../src/app/api/atas/buscar/route';
import { getProviderAvailability } from '../src/lib/providerConfig';
import { consultarUasgsUf, pertenceAUf } from '../src/lib/uasgUf';
import { enrichWithPncpLinks } from '../src/lib/links';
import { fetchFornecedorContato } from '../src/lib/supplierData';
import { POST as catalogo } from '../src/app/api/atas/catalogo/route';
import { POST as empenhos } from '../src/app/api/atas/empenhos/route';

vi.mock('../src/lib/csvBase', () => ({
  buscarNaBaseCsv: vi.fn(async () => { throw new Error('Base local CSV indisponível no teste.'); }),
}));

const filters = {
  codigoPdm: '6661',
  esfera: ['F', 'E', 'M'] as Array<'F' | 'E' | 'M'>,
  dataVigenciaInicialMin: '2025-11-18',
  dataVigenciaInicialMax: '2026-11-18',
  apenasVigentesHoje: false,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('pesquisa no Portal de Compras', () => {
  it('reutiliza resultados de pesquisa e expõe o estado do cache', async () => {
    vi.stubEnv('VERCEL', '1');
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: {
      resultado: [], totalPaginas: 1, totalRegistros: 0, paginasRestantes: 0,
    } });
    const query = { ...filters, codigoPdm: '987654321', pagina: 1, tamanhoPagina: 10 };
    const first = await fetchARPItemsWithCache(query, { referenceDate: '2026-12-03' });
    const second = await fetchARPItemsWithCache(query, { referenceDate: '2026-12-03' });
    expect(first.cacheStatus).toBe('MISS');
    expect(second.cacheStatus).toBe('HIT');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('desativa conexões com configuração ausente ou de exemplo', () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'undefined');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'seu-client-id');
    vi.stubEnv('AZURE_AD_CLIENT_SECRET', 'exemplo');
    expect(getProviderAvailability()).toEqual({ google: false, microsoft: false });
    vi.stubEnv('AZURE_AD_CLIENT_ID', '12345678-1234-1234-1234-123456789012');
    vi.stubEnv('AZURE_AD_CLIENT_SECRET', 'valor-configurado');
    vi.stubEnv('AZURE_AD_TENANT_ID', 'common');
    expect(getProviderAvailability()).toEqual({ google: false, microsoft: true });
    vi.stubEnv('AZURE_AD_TENANT_ID', '../invalid');
    expect(getProviderAvailability().microsoft).toBe(false);
  });

  it('define validade por mês de calendário e limita datas no fim do mês', () => {
    expect(getDefaultValidityRange('2026-12-02')).toEqual({ min: '2027-01-02', max: '2028-01-02' });
    expect(getDefaultValidityRange('2028-01-31')).toEqual({ min: '2028-02-29', max: '2029-02-28' });
  });

  it('calcula o prazo de 90 dias pela data de referência, inclusive em ano bissexto', () => {
    expect(addCalendarDays('2028-01-31', 90)).toBe('2028-04-30');
    expect(() => addCalendarDays('2028-02-30', 90)).toThrow();
  });

  it('usa a data recebida do Portal no horário de Brasília, independentemente do relógio local', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('1999-01-01T00:00:00Z'));
      const date = dateFromHttpHeader('Thu, 03 Dec 2026 01:00:00 GMT');
      expect(date).toBe('2026-12-02');
      expect(daysUntil('2026-12-02', date)).toBe(0);
      expect(daysUntil('2026-12-01', date)).toBe(-1);
      expect(daysUntil('', date)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('consulta páginas menores e mantém a paginação e os dados oficiais', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [{
        numeroAtaRegistroPreco: '00008/2025', numeroItem: '00001', codigoItem: 618577,
        descricaoItem: 'MICROCOMPUTADOR', valorUnitario: 11957, quantidadeHomologadaItem: 15,
        nomeUnidadeGerenciadora: 'Órgão', codigoUnidadeGerenciadora: '070021',
      }],
      totalPaginas: 1, totalRegistros: 21,
    } });
    const result = await fetchARPItems(filters);
    expect(get).toHaveBeenCalledWith(expect.stringContaining('tamanhoPagina=10'), expect.objectContaining({ timeout: 55_000 }));
    expect(result.totalPaginas).toBe(1);
    expect(result.paginasNavegaveis).toBe(3);
    expect(result.items[0]).toMatchObject({
      codigoCatmat: '618577', numeroAta: '00008/2025', numeroItemAta: 1,
      valorUnitarioAta: 11957, quantidadeAta: 15, uasg: '070021',
    });

  });

  it('permite localizar uma ata pelo número de registro ou controle PNCP', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: {
      resultado: [
        { numeroAtaRegistroPreco: '00008/2025', descricaoItem: 'Material de escritório' },
        { numeroAtaRegistroPreco: '00009/2025', numeroControlePncpAta: '00394494000136-1-000918/2025-000004', descricaoItem: 'Material de escritório' },
      ], totalPaginas: 1, totalRegistros: 2,
    } });

    const byNumber = await fetchARPItems({ ...filters, palavraChave: '00008/2025' });
    const byPncpControl = await fetchARPItems({ ...filters, palavraChave: '918/2025' });
    expect(byNumber.items.map(item => item.numeroAta)).toEqual(['00008/2025']);
    expect(byPncpControl.items.map(item => item.numeroAta)).toEqual(['00009/2025']);
  });

  it('envia UASG como filtro oficial para a pesquisa', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: { resultado: [], totalPaginas: 0, totalRegistros: 0, paginasRestantes: 0 } });
    await fetchARPItems({ ...filters, codigoUnidadeGerenciadoraFiltro: '153178' });
    expect(get.mock.calls[0][0]).toContain('codigoUnidadeGerenciadora=153178');
  });

  it('informa claramente o esgotamento do tempo na rota local', async () => {
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    vi.spyOn(axios, 'head').mockResolvedValueOnce({ headers: { date: 'Wed, 02 Dec 2026 14:00:00 GMT' } });
    vi.spyOn(axios, 'get').mockRejectedValueOnce({ code: 'ECONNABORTED' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const request = new NextRequest('http://localhost:3000/api/atas/buscar', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json' },
      body: JSON.stringify(filters),
    });

    const response = await POST(request);
    expect(response.status).toBe(504);
    expect((await response.json()).error).toContain('55 segundos');
  });

  it('não calcula vigência quando não é possível confirmar a data externa', async () => {
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    vi.spyOn(axios, 'head').mockRejectedValueOnce(new Error('rede indisponível'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const request = new NextRequest('http://localhost:3000/api/atas/buscar', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json' },
      body: JSON.stringify(filters),
    });
    const response = await POST(request);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('confirmar a data atual');
  });

  it('filtra esfera pelo cadastro da UASG e avisa quando não é possível identificar', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      if (String(url).includes('2_consultarARPItem')) return { data: {
        resultado: [
          { codigoUnidadeGerenciadora: '070021', descricaoItem: 'federal' },
          { codigoUnidadeGerenciadora: '999999', descricaoItem: 'desconhecida' },
        ], totalPaginas: 1, totalRegistros: 2,
      } };
      if (String(url).includes('1_consultarUasg')) {
        const params = config?.params as { codigoUasg?: string } | undefined;
        return { data: { resultado: params?.codigoUasg === '070021' ? [{ codigoUasg: '070021', codigoOrgao: 14000 }] : [] } };
      }
      return { data: { resultado: [{ codigoOrgao: 14000, esfera: 'F' }] } };
    });
    const result = await fetchARPItems({ ...filters, esfera: ['F'] }, { local: true });
    expect(result.items.map(item => item.descricaoItem)).toEqual(['federal']);
    expect(result.esferaNaoConfirmada).toBe(1);
    expect(vi.mocked(axios.get).mock.calls[0][1]?.timeout).toBe(55000);
  });

  it('aplica validade final à página e calcula paginação com o tamanho solicitado', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [
        { descricaoItem: 'antes', dataVigenciaFinal: '2027-01-01' },
        { descricaoItem: 'limite', dataVigenciaFinal: '2027-01-02' },
        { descricaoItem: 'depois', dataVigenciaFinal: '2028-01-03' },
      ], totalPaginas: 0, totalRegistros: 101,
    } });
    const result = await fetchARPItems({ ...filters, dataVigenciaFinalMin: '2027-01-02', dataVigenciaFinalMax: '2028-01-02', tamanhoPagina: 50 });
    expect(get).toHaveBeenCalledWith(expect.stringContaining('tamanhoPagina=50'), expect.anything());
    expect(result.items.map(item => item.descricaoItem)).toEqual(['limite']);
    expect(result.totalPaginas).toBe(0);
    expect(result.paginasNavegaveis).toBe(3);
  });

  it('usa a data externa para vigência mesmo quando o relógio do computador está errado', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('1999-01-01T00:00:00Z'));
      vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
        resultado: [{ descricaoItem: 'vencida', dataVigenciaFinal: '2026-12-01' }, { descricaoItem: 'vigente', dataVigenciaFinal: '2026-12-02' }],
        totalPaginas: 1, totalRegistros: 2,
      } });
      const result = await fetchARPItems({ ...filters, apenasVigentesHoje: true }, { referenceDate: '2026-12-02' });
      expect(result.items.map(item => item.descricaoItem)).toEqual(['vigente']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('mantém campos ausentes da fonte vazios, sem criar um item fictício', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [{ descricaoItem: null, numeroItem: null, numeroControlePncpAta: null, numeroAtaRegistroPreco: null }],
      totalPaginas: 1, totalRegistros: 1,
    } });
    const result = await fetchARPItems(filters);
    expect(result.items[0]).toMatchObject({ descricaoItem: '', numeroItem: '', numeroControlePncpAta: '', numeroAta: '' });
  });

  it('envia datas padrão verificadas e conserva metadados originais e links oficiais', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [{ numeroControlePncpAta: '00394494000136-1-000918/2025-000004', linkAtaPNCP: 'https://pncp.gov.br/ata-oficial', linkCompraPNCP: 'https://pncp.gov.br/compra-oficial' }],
      totalPaginas: 2, totalRegistros: 30, paginasRestantes: 1,
    } });
    const result = await fetchARPItems({ ...filters, dataVigenciaInicialMin: undefined, dataVigenciaInicialMax: undefined, tamanhoPagina: 500 }, { referenceDate: '2026-11-18' });
    expect(get.mock.calls[0][0]).toContain('dataVigenciaInicialMin=2025-11-18');
    expect(get.mock.calls[0][0]).toContain('dataVigenciaInicialMax=2026-11-18');
    expect(result).toMatchObject({ totalPaginas: 2, totalRegistros: 30, paginasRestantes: 1 });
    expect(enrichWithPncpLinks(result.items[0])).toMatchObject({ linkAtaPncp: 'https://pncp.gov.br/ata-oficial', linkEditalPncp: 'https://pncp.gov.br/compra-oficial' });
    expect(enrichWithPncpLinks({ ...result.items[0], linkAtaPncp: 'javascript:alert(1)' }).linkAtaPncp).toBe('https://pncp.gov.br/app/atas/00394494000136/2025/918/4');
  });

  it('consulta todas as páginas das UASGs e reutiliza somente um cadastro completo', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ resultado: [{ codigoUasg: '000123' }], totalRegistros: 2 }))
      .mockResolvedValueOnce(Response.json({ resultado: [{ codigoUasg: '456' }], totalRegistros: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await consultarUasgsUf('AC');
    expect(pertenceAUf(result, '123')).toBe(true);
    expect(pertenceAUf(result, '000456')).toBe(true);
    expect(pertenceAUf(result, '')).toBe(false);
    await consultarUasgsUf('AC');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('tamanhoPagina');
  });

  it('não usa cadastro de UASGs incompleto', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ resultado: [], totalRegistros: 2 })));
    await expect(consultarUasgsUf('AP')).rejects.toThrow('incompleto');
  });

  it('repete falhas temporárias do cadastro de unidades', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ resultado: [{ codigoUasg: '123456' }], totalRegistros: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await consultarUasgsUf('RR')).toEqual(new Set(['123456']));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('limita consultas simultâneas ao cadastro de unidades', async () => {
    let active = 0;
    let peak = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 20));
      active--;
      return Response.json({ resultado: [{ codigoUasg: '123456' }], totalRegistros: 1 });
    }));
    await Promise.all(['TO', 'PI', 'CE'].map(uf => consultarUasgsUf(uf)));
    expect(peak).toBe(2);
  });

  it('expõe sugestões do catálogo sem inventar resultados', async () => {
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ resultado: [{ codigoItem: 123, codigoPdm: 6661, descricaoItem: 'Computador' }], totalRegistros: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await catalogo(new NextRequest('http://localhost:3000/api/atas/catalogo', {
      method: 'POST', headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json' },
      body: JSON.stringify({ termo: 'Computador' }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).resultado[0].codigoItem).toBe(123);
    expect(String(fetchMock.mock.calls[0][0])).toContain('descricaoItem=Computador');
  });

  it('recorre ao cadastro oficial quando BrasilAPI falha', async () => {
    const cnpj = '99000000000199';
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(new Error('indisponível'))
      .mockResolvedValueOnce(Response.json({ resultado: [{ cnpj, nomeRazaoSocialFornecedor: 'Fornecedor', porteEmpresaNome: 'ME', naturezaJuridicaNome: 'Sociedade' }] })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await fetchFornecedorContato(cnpj)).toMatchObject({ razaoSocial: 'Fornecedor', porteEmpresaNome: 'ME', naturezaJuridica: 'Sociedade' });
  });

  it('lista empenhos do item sem somar registros de outras unidades ou itens', async () => {
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      resultado: [
        { numeroItem: '00004', unidade: '123', tipo: 'GERENCIADORA', quantidadeEmpenhada: 8, saldoEmpenho: 2 },
        { numeroItem: '00005', unidade: '456', quantidadeEmpenhada: 100 },
      ], totalRegistros: 2,
    })));
    const response = await empenhos(new NextRequest('http://localhost:3000/api/atas/empenhos', {
      method: 'POST', headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json' },
      body: JSON.stringify({ numeroAta: '00012/2025', unidadeGerenciadora: '153178', numeroItem: '4' }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).registros).toEqual([{ numeroItem: '00004', unidade: '123', tipo: 'GERENCIADORA', quantidadeEmpenhada: 8, saldoEmpenho: 2 }]);
  });
});
