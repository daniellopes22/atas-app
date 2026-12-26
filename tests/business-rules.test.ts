import { describe, expect, it, vi } from 'vitest';
import {
  calcularSaldoAdesao,
  convertToPncpAtaLink,
  convertToPncpEditalLink,
  convertToPropostaItemLink,
  formatContatoPlanilha,
} from '../src/lib/links';
import {
  getConsumoHeaders,
  getContratoHeaders,
  getPermanenteHeaders,
  mapToConsumoRow,
  mapToContratoRow,
  mapToPermanenteRow,
  rowsToSheetValues,
  rowsForGoogleAppend,
} from '../src/lib/sheetMapping';
import type { ARPItem } from '../src/types';
import { itemSelectionKey } from '../src/lib/itemSelection';
import { searchSchema, spreadsheetQuerySchema } from '../src/lib/validation';
import { exportStandardWorkbook, exportToExcel } from '../src/lib/excelExport';
import { exportToOds } from '../src/lib/odsExport';
import JSZip from 'jszip';
import * as ExcelJS from 'exceljs';
import { NextRequest } from 'next/server';
import { isLocalDesktopRequest } from '../src/lib/localMode';
import { consultarAdesoes } from '../src/lib/adesoes';
import { buildStandardWorkbook } from '../src/lib/spreadsheet-template';
import { appendRowsToExcel } from '../src/lib/microsoftGraph';
import { getExistingRows as getExcelRows, listUserSpreadsheets as listExcelFiles } from '../src/lib/microsoftGraph';
import { duplicateIndexes } from '../src/lib/sheetDuplicates';
import { filterResults, initialResultFilters } from '../src/lib/filterResults';
import { readSelection, serializeSelection } from '../src/lib/selectedStorage';
import { calcularSaldoAdesaoItem } from '../src/lib/saldoAdesao';

const item: ARPItem = {
  numeroControlePncpAta: '00394494000136-1-000918/2025-000004',
  numeroAtaRegistroPreco: '00012/2025', numeroItem: '04', codigoItem: 1,
  descricaoItem: '=ITEM PERIGOSO', tipoItem: 'Marca', quantidadeHomologadaItem: 100,
  classificacaoFornecedor: '', niFornecedor: '00394494000136', nomeRazaoSocialFornecedor: 'Fornecedor',
  quantidadeHomologadaVencedor: 100, valorUnitario: 12.5, valorTotal: 1250,
  maximoAdesao: 0, nomeUnidadeGerenciadora: 'UFRRJ', nomeModalidadeCompra: '', idCompra: '',
  numeroControlePncpCompra: '', dataHoraInclusao: '', dataHoraAtualizacao: '', quantidadeEmpenhada: 0,
  percentualMaiorDesconto: 0, situacaoSicaf: '', dataHoraExclusao: '', itemExcluido: false,
  codigoPdm: 6661, nomePdm: 'Material', codigoUnidadeGerenciadora: '153178', numeroCompra: '900142025',
  anoCompra: '2025', codigoModalidadeCompra: '', dataAssinatura: '',
  dataVigenciaInicial: '2025-01-01T00:00:00Z', dataVigenciaFinal: '2026-12-31T00:00:00Z',
  numeroAta: '00012/2025', numeroItemAta: 4, codigoPdmStr: '6661', codigoCatmat: '6661',
  marcaModelo: '+modelo', valorUnitarioEstimado: 10, valorUnitarioAta: 12.5, quantidadeAta: 100,
  uasg: '153178', orgaoNome: 'UFRRJ', esfera: 'F',
};

describe('Lei 14.133/2021: saldo de adesão', () => {
  it('separa adesões aceitas, pendentes e canceladas e calcula os dois tetos', () => {
    const saldo = calcularSaldoAdesaoItem(10, [
      { quantidadeAprovadaAdesao: 18, situacao: 'aprovada', codigoUnidadeNaoParticipante: '00123' },
      { quantidadeSolicitada: 4, situacao: 'em análise' },
      { quantidadeSolicitada: 99, situacao: 'cancelada' },
    ], '123');
    expect(saldo).toMatchObject({
      tetoGlobal: 20,
      tetoIndividualOrgao: 5,
      totalQuantidadeAceita: 18,
      totalQuantidadeSolicitadaPendente: 4,
      totalQuantidadeSolicitadaGeral: 4,
      saldoGlobalRestante: 2,
      saldoIndividualRestante: 0,
      disponivelParaOrgao: 0,
      disponivelConsiderandoPendentes: 0,
      quantidadeSolicitadaCompleta: false,
    });
  });

  it('não transforma dados ausentes da API em zeros confirmados', () => {
    const saldo = calcularSaldoAdesaoItem(10, [{ quantidadeAprovadaAdesao: 2 }]);
    expect(saldo.totalQuantidadeAceita).toBe(2);
    expect(saldo.quantidadeSolicitadaCompleta).toBe(false);
    expect(saldo.situacaoCompleta).toBe(false);
    expect(saldo.adesoes?.[0]).toMatchObject({
      quantidadeSolicitada: 0,
      quantidadeSolicitadaInformada: false,
      situacao: 'aprovada',
    });

  });

  it('rejeita quantidade registrada inválida e não considera booleanos como quantidades informadas', () => {
    expect(() => calcularSaldoAdesaoItem(-1, [])).toThrow('Quantidade registrada inválida');
    expect(calcularSaldoAdesaoItem(10, [{ situacao: 'aprovada', quantidadeAceita: false }])).toMatchObject({
      quantidadeAceitaCompleta: false, totalQuantidadeAceita: 0,
    });
  });

  it('calcula 50% individual e teto global 2x', () => {
    expect(calcularSaldoAdesao(100, 0)).toMatchObject({ limiteOrgaoCarona: 50, saldoGlobalRestante: 200, saldoDisponivelOrgao: 50, indicador: 'disponivel' });
  });

  describe('consulta de adesões', () => {
    const consulta = { numeroAta: '00008/2025', unidadeGerenciadora: '200342', numeroItem: '00005', quantidadeAta: 1000 };

    it('soma todas as páginas mesmo quando o total de páginas é incorreto', async () => {
      const fetchMock = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('3_consultarUnidadesItem')) return Response.json({ resultado: [], totalRegistros: 0 });
        return url.includes('pagina=1')
          ? Response.json({ resultado: Array(500).fill({ quantidadeAprovadaAdesao: 1 }), totalRegistros: 501, totalPaginas: 1 })
          : Response.json({ resultado: [{ quantidadeAprovadaAdesao: 2 }], totalRegistros: 501, totalPaginas: 1 });
      });
      vi.stubGlobal('fetch', fetchMock);
      try {
        expect(await consultarAdesoes({ ...consulta, revalidar: true })).toMatchObject({ quantidadeAutorizada: 502, saldoDisponivelOrgao: 500 });
        expect(fetchMock).toHaveBeenCalledTimes(3);
      } finally { vi.unstubAllGlobals(); }
    });

    describe('planilha padrão e Excel Online', () => {
      it('cria abas com cabeçalhos na linha 2, sem linhas de exemplo', () => {
        const workbook = buildStandardWorkbook();
        for (const [name, columns] of [['Atas - Mat. Consumo', 23], ['Atas - Mat. Permanente', 23], ['Atas - Contratos', 24]] as const) {
          const sheet = workbook.getWorksheet(name)!;
          expect(sheet.getRow(2).cellCount).toBe(columns);
          expect(sheet.getRow(3).cellCount).toBe(0);
        }
      });

      it('envia valores e fórmulas separadamente para a próxima linha real', async () => {
        const fetchMock = vi.fn()
          .mockResolvedValueOnce(Response.json({ rowIndex: 1, rowCount: 3 }))
          .mockResolvedValueOnce(Response.json({}));
        vi.stubGlobal('fetch', fetchMock);
        try {
          const result = await appendRowsToExcel('token', 'id', 'Atas - Mat. Consumo', [item], 'consumo');
          expect(result.success).toBe(true);
          const [url, options] = fetchMock.mock.calls[1];
          expect(url).toContain('A5:W5');
          const body = JSON.parse(options.body);
          expect(body.values[0][3]).toBeNull();
          expect(body.formulas[0][3]).toBe('=O5');
          expect(body.values[0][5]).toBe(12.5);
          expect(body.formulas[0][5]).toBeNull();
        } finally { vi.unstubAllGlobals(); }
      });
    });

    it('usa o teto legal como fallback quando a lista de adesões está incompleta', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => url.includes('3_consultarUnidadesItem')
        ? Response.json({ resultado: [{ codigoUnidade: '200342', tipoUnidade: 'GERENCIADORA', saldoAdesoes: 15 }], totalRegistros: 1 })
        : Response.json({ resultado: [], totalRegistros: 1, totalPaginas: 1 })));
      try {
        expect(await consultarAdesoes({ ...consulta, revalidar: true })).toMatchObject({
          statusValidacao: 'fallback_teto_legal',
          disponivelParaOrgao: 15,
          saldoGlobalInformadoPortal: 15,
          fonte: 'estimativa',
        });
      } finally { vi.unstubAllGlobals(); }
    });

    it('usa o saldo oficial da unidade gerenciadora, sem somar saldos repetidos', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => url.includes('3_consultarUnidadesItem')
        ? Response.json({ resultado: [
          { codigoUnidade: '000001', tipoUnidade: 'PARTICIPANTE', saldoAdesoes: 15 },
          { codigoUnidade: '200342', tipoUnidade: 'GERENCIADORA', saldoAdesoes: 15, qtdLimiteAdesao: 2000, quantidadeRegistrada: 500 },
        ], totalRegistros: 2 })
        : Response.json({ resultado: [{ quantidadeAprovadaAdesao: 2 }], totalRegistros: 1, totalPaginas: 1 })));
      try {
        expect(await consultarAdesoes({ ...consulta, revalidar: true })).toMatchObject({
          fonte: 'oficial',
          saldoGlobalRestante: 1998,
          saldoGlobalInformadoPortal: 15,
          saldoDisponivelOrgao: 15,
          disponivelParaOrgao: 15,
          limiteOrgaoCarona: 500,
          limiteAdesaoInformado: 2000,
          limiteQueRestringe: 'portal',
        });
      } finally { vi.unstubAllGlobals(); }
    });

    it('não oferece saldo quando a unidade informa que não aceita adesões', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => url.includes('3_consultarUnidadesItem')
        ? Response.json({ resultado: [{ codigoUnidade: '200342', tipoUnidade: 'GERENCIADORA', saldoAdesoes: 300, aceitaAdesao: false }], totalRegistros: 1 })
        : Response.json({ resultado: [], totalRegistros: 0, totalPaginas: 0 })));
      try {
        expect(await consultarAdesoes({ ...consulta, revalidar: true })).toMatchObject({ fonte: 'oficial', saldoDisponivelOrgao: 0, indicador: 'esgotado' });
      } finally { vi.unstubAllGlobals(); }
    });

    it('não trata HTTP 404 da lista como ausência confirmada sem unidade gerenciadora', async () => {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => url.includes('5_consultarAdesoesItem')
        ? new Response(null, { status: 404 })
        : Response.json({ resultado: [], totalRegistros: 0 })));
      try {
        expect(await consultarAdesoes({ ...consulta, revalidar: true })).toMatchObject({
          statusValidacao: 'fallback_teto_legal',
          totalQuantidadeAceita: 0,
          disponivelParaOrgao: 500,
        });
      } finally { vi.unstubAllGlobals(); }
    });

    it('repete respostas HTTP 503 e respeita a fila global de duas consultas', async () => {
      let active = 0;
      let maximumActive = 0;
      const attempts = new Map<string, number>();
      vi.stubGlobal('fetch', vi.fn(async (input: string) => {
        active++;
        maximumActive = Math.max(maximumActive, active);
        await new Promise(resolve => setTimeout(resolve, 10));
        active--;
        if (input.includes('5_consultarAdesoesItem')) {
          const count = (attempts.get(input) ?? 0) + 1;
          attempts.set(input, count);
          if (count === 1) return new Response('temporarily unavailable', { status: 503 });
        }
        return Response.json({ resultado: [], totalRegistros: 0 });
      }));
      try {
        const results = await Promise.all(Array.from({ length: 4 }, (_, index) => consultarAdesoes({
          ...consulta, numeroAta: `RETRY-${index}`, revalidar: true,
        })));
        expect(results.every(result => result.statusValidacao === 'validado_sem_adesoes')).toBe(true);
        expect([...attempts.values()].every(count => count === 2)).toBe(true);
        expect(maximumActive).toBeLessThanOrEqual(2);
      } finally { vi.unstubAllGlobals(); }
    });

    it('usa cache local e permite ignorá-lo ao revalidar', async () => {
      const fetchMock = vi.fn(async () => Response.json({ resultado: [], totalRegistros: 0 }));
      vi.stubGlobal('fetch', fetchMock);
      try {
        const itemComChaveUnica = { ...consulta, numeroAta: 'CACHE-TESTE-2026' };
        await consultarAdesoes({ ...itemComChaveUnica, revalidar: true });
        await consultarAdesoes(itemComChaveUnica);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await consultarAdesoes({ ...itemComChaveUnica, revalidar: true });
        expect(fetchMock).toHaveBeenCalledTimes(4);
      } finally { vi.unstubAllGlobals(); }
    });

    it('não confunde valores nulos da unidade com saldo zero', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('3_consultarUnidadesItem')
        ? Response.json({ resultado: [{ codigoUnidade: '200342', tipoUnidade: 'GERENCIADORA', saldoAdesoes: null, qtdLimiteAdesao: null }], totalRegistros: 1 })
        : Response.json({ resultado: [], totalRegistros: 0 })));
      try {
        const saldo = await consultarAdesoes({ ...consulta, numeroAta: 'NULO-TESTE', revalidar: true });
        expect(saldo.saldoGlobalInformadoPortal).toBeUndefined();
        expect(saldo.limiteAdesaoInformado).toBeUndefined();
        expect(saldo.saldoDisponivelOrgao).toBe(500);
      } finally { vi.unstubAllGlobals(); }
    });

    it('não reutiliza o cálculo de outra quantidade registrada', async () => {
      const fetchMock = vi.fn(async () => Response.json({ resultado: [], totalRegistros: 0 }));
      vi.stubGlobal('fetch', fetchMock);
      try {
        const base = { ...consulta, numeroAta: 'QUANTIDADE-TESTE-FASE1' };
        expect((await consultarAdesoes({ ...base, quantidadeAta: 10, revalidar: true })).tetoGlobal).toBe(20);
        expect((await consultarAdesoes({ ...base, quantidadeAta: 20 })).tetoGlobal).toBe(40);
      } finally { vi.unstubAllGlobals(); }
    });

    it('não considera ausência em uma página posterior como lista completa', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url.includes('3_consultarUnidadesItem')) return Response.json({ resultado: [], totalRegistros: 0 });
        if (url.includes('pagina=1')) return Response.json({ resultado: [{ quantidadeAprovadaAdesao: 1 }], totalRegistros: 2 });
        return new Response(null, { status: 404 });
      }));
      try {
        expect(await consultarAdesoes({ ...consulta, numeroAta: 'PAGINA-TESTE', revalidar: true })).toMatchObject({ statusValidacao: 'fallback_teto_legal', quantidadeAceitaCompleta: false });
      } finally { vi.unstubAllGlobals(); }
    });

    it('consulta páginas adicionais mesmo quando o Portal entrega menos itens que o solicitado', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url.includes('3_consultarUnidadesItem')) return Response.json({ resultado: [], totalRegistros: 0 });
        const pagina = new URL(url).searchParams.get('pagina');
        return Response.json({ resultado: [{ quantidadeAprovadaAdesao: 1, codigoUnidadeNaoParticipante: pagina }], totalRegistros: 2 });
      }));
      try {
        expect(await consultarAdesoes({ ...consulta, numeroAta: 'CURTA-TESTE', revalidar: true })).toMatchObject({ statusValidacao: 'validado_oficial', totalQuantidadeAceita: 2 });
      } finally { vi.unstubAllGlobals(); }
    });
  });

  it('arredonda quantidade ímpar para baixo', () => {
    expect(calcularSaldoAdesao(15, 0).limiteOrgaoCarona).toBe(7);
  });

  it('limita saldo pelo teto global remanescente', () => {
    expect(calcularSaldoAdesao(100, 180)).toMatchObject({ saldoGlobalRestante: 20, saldoDisponivelOrgao: 20, indicador: 'disponivel' });
  });

  it('marca saldo esgotado ao atingir teto global', () => {
    expect(calcularSaldoAdesao(100, 200)).toMatchObject({ saldoDisponivelOrgao: 0, indicador: 'esgotado' });
  });
});

describe('links públicos', () => {
  it('reconstrói links PNCP removendo zeros de sequências', () => {
    expect(convertToPncpAtaLink(item.numeroControlePncpAta)).toBe('https://pncp.gov.br/app/atas/00394494000136/2025/918/4');
    expect(convertToPncpEditalLink(item.numeroControlePncpAta)).toBe('https://pncp.gov.br/app/editais/00394494000136/2025/918');
  });

  it('rejeita controle PNCP inválido sem lançar erro', () => {
    expect(convertToPncpAtaLink('inválido')).toBe('');
    expect(convertToPncpEditalLink('')).toBe('');
  });

  it('monta link Comprasnet com padding e item', () => {
    expect(convertToPropostaItemLink(item)).toBe('https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra/item/04?compra=15317805900142025');
    expect(convertToPropostaItemLink({ ...item, numeroCompra: '' })).toBe('');
    expect(convertToPropostaItemLink({ ...item, numeroItem: '' })).toBe('');
  });
});

describe('mapeamento de planilhas', () => {
  it('restaura itens selecionados e rejeita formato ou versão inválidos', () => {
    const records = { [itemSelectionKey(item)]: item };
    expect(readSelection(serializeSelection(records))).toEqual(records);
    expect(() => readSelection('{"version":2,"items":[]}')).toThrow();
    expect(readSelection('{"version":1,"items":[{}]}')).toEqual({});
    expect(readSelection(JSON.stringify({ version: 1, items: [{}, item] }))).toEqual(records);
  });
  it('preserva a justificativa do limite manual e descarta quantidades inválidas na seleção', () => {
    const annotated = { ...item, quantidadeDesejadaAdesao: 12, limiteManualAdesao: 20, justificativaLimiteManual: 'Extrato atualizado', uasgReferenciaLimiteManual: '123456' };
    expect(readSelection(serializeSelection({ [itemSelectionKey(annotated)]: annotated }))[itemSelectionKey(annotated)]).toEqual(annotated);
    expect(readSelection(serializeSelection({ [itemSelectionKey(item)]: { ...item, quantidadeDesejadaAdesao: -1 } }))).toEqual({});
    expect(readSelection(serializeSelection({ [itemSelectionKey(item)]: { ...item, limiteManualAdesao: -1 } }))).toEqual({});
  });
  it('filtra e ordena resultados sem tratar saldo desconhecido como confirmado', () => {
    const saldo = { ...calcularSaldoAdesao(100, 0), statusValidacao: 'validado_sem_adesoes' as const, quantidadeAceitaCompleta: true, aceitaAdesao: true };
    const rows = [
      { ...item, descricaoItem: 'primeiro', orgaoNome: 'Universidade', dataVigenciaFinal: '2026-03-02', saldoAdesao: saldo },
      { ...item, descricaoItem: 'segundo', orgaoNome: 'Hospital', dataVigenciaFinal: '2026-03-03', saldoAdesao: { ...saldo, saldoDisponivelOrgao: 10 } },
      { ...item, descricaoItem: 'desconhecido', dataVigenciaFinal: '2026-03-04' },
    ];
    const now = '2026-01-01';
    expect(filterResults(rows, { ...initialResultFilters, sort: 'balance' }, now).map(row => row.descricaoItem)).toEqual(['primeiro', 'segundo']);
    expect(filterResults(rows, { ...initialResultFilters, onlyAcceptsAdhesion: false, sort: 'balance' }, now).map(row => row.descricaoItem)).toEqual(['primeiro', 'segundo', 'desconhecido']);
    expect(filterResults(rows, { ...initialResultFilters, onlyAvailable: true, over60Days: true }, now).map(row => row.descricaoItem)).toEqual(['segundo']);
    expect(filterResults(rows, { ...initialResultFilters, onlyAcceptsAdhesion: false, minDays: 60 }, now).map(row => row.descricaoItem)).toEqual(['segundo', 'desconhecido']);
    expect(filterResults(rows, { ...initialResultFilters, text: 'universidade' }, now)).toHaveLength(1);
    expect(filterResults([{ ...item, marcaModelo: 'Positivo' }], { ...initialResultFilters, onlyAcceptsAdhesion: false, text: 'positivo' }, now)).toHaveLength(1);
    const quantidade = [{ ...item, descricaoItem: 'menor', quantidadeAta: 2 }, { ...item, descricaoItem: 'maior', quantidadeAta: 30 }];
    expect(filterResults(quantidade, { ...initialResultFilters, onlyAcceptsAdhesion: false, sort: 'quantity' }, now).map(row => row.descricaoItem)).toEqual(['maior', 'menor']);
    expect(filterResults(quantidade, { ...initialResultFilters, onlyAcceptsAdhesion: false, sort: 'quantity-asc' }, now).map(row => row.descricaoItem)).toEqual(['menor', 'maior']);
    expect(filterResults(rows, { ...initialResultFilters, onlyAcceptsAdhesion: false, sort: 'balance-asc' }, now).map(row => row.descricaoItem)).toEqual(['segundo', 'primeiro', 'desconhecido']);
  });
  it('identifica duplicidades nas três abas e também dentro da seleção', () => {
    for (const [type, ataCol, itemCol] of [['consumo', 10, 11], ['permanente', 9, 10], ['contratos', 7, 8]] as const) {
      const row = Array(24).fill('');
      row[ataCol] = '12/2025';
      row[itemCol] = '0004';
      expect(duplicateIndexes([item, { ...item, numeroAta: '13/2025' }, { ...item, numeroAta: '13/2025' }], [row], type)).toEqual([0, 2]);
    }
    expect(() => duplicateIndexes([{ ...item, numeroAta: '' }], [], 'consumo')).toThrow('falta o número');
    expect(() => duplicateIndexes([{ ...item, numeroItem: '', numeroItemAta: 0 }], [], 'consumo')).toThrow('falta o número');
  });

  it('mantém referências relativas ao inserir no Google quando a linha é decidida pelo servidor', () => {
    const row = rowsForGoogleAppend([item], 'consumo')[0];
    expect(row[3]).toBe('=INDEX(O:O,ROW())');
    expect(row[6]).toBe('=INDEX(F:F,ROW())*INDEX(D:D,ROW())');
    expect(row[0]).toBe("'=ITEM PERIGOSO");
    expect(row[16]).toContain('INDEX(P:P,ROW())');
  });

  it('interpreta o deslocamento do intervalo existente no Excel', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      rowIndex: 1, columnIndex: 7, values: [['cabeçalho'], ['00012/2025', '00004']],
    })));
    try {
      const rows = await getExcelRows('token', 'id', 'Atas - Contratos');
      expect(duplicateIndexes([item], rows, 'contratos')).toEqual([0]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('lista apenas arquivos xlsx e aceita identificadores válidos do OneDrive', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      value: [
        { id: '123!456', name: 'Planilha.XLSX', file: {}, parentReference: { driveId: 'b!123' } },
        { id: '2', name: 'Antiga.xls', file: {} },
        { id: '3', name: 'Pasta.xlsx', folder: {} },
      ],
    })));
    try {
      expect(await listExcelFiles('token')).toEqual([
        { id: '123!456', name: 'Planilha.XLSX', provider: 'microsoft', sheets: [], driveId: 'b!123' },
      ]);
      expect(spreadsheetQuerySchema.safeParse({ spreadsheetId: '123!456', driveId: 'b!123', provider: 'microsoft' }).success).toBe(true);
      expect(spreadsheetQuerySchema.safeParse({ spreadsheetId: '../segredo', provider: 'microsoft' }).success).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });
  it('mantém posições e quantidade de colunas das três abas', () => {
    const semItem = { ...item, numeroItem: '', numeroItemAta: 0 };
    expect(mapToConsumoRow(semItem, 3).item).toBe('');
    expect(mapToPermanenteRow(semItem, 3).item).toBe('');
    expect(mapToContratoRow(semItem, 3).item).toBe('');
    const consumo = mapToConsumoRow(item, 42);
    const permanente = mapToPermanenteRow(item, 42);
    const contratos = mapToContratoRow(item, 42);
    expect(rowsToSheetValues([consumo], getConsumoHeaders())[0]).toHaveLength(23);
    expect(rowsToSheetValues([permanente], getPermanenteHeaders())[0]).toHaveLength(23);
    expect(rowsToSheetValues([contratos], getContratoHeaders())[0]).toHaveLength(24);
    expect(consumo.quant).toBe('=O42');
    expect(consumo.quantDispAdesao).toBe('=ROUNDDOWN(N42/2,0)');
    expect(consumo.saldoAdesao).toContain('IF(P42=""');
    expect(consumo.autorizados).toBe('');
    expect(consumo.regularidade).toBe('Não verificada');
    expect(permanente.dispAdesao).toBe('=ROUNDDOWN(D42/2,0)');
    expect(contratos.saldoAdesao).toContain('IF(M42=""');
    expect(contratos.autorizados).toBe('');
  });

  describe('seleção de itens', () => {
    it('distingue itens e fornecedores de uma mesma ata', () => {
      expect(itemSelectionKey(item)).not.toBe(itemSelectionKey({ ...item, numeroItem: '05' }));
      expect(itemSelectionKey(item)).not.toBe(itemSelectionKey({ ...item, niFornecedor: '12345678000190' }));
      expect(itemSelectionKey(item)).not.toBe(itemSelectionKey({ ...item, uasg: '123456' }));
      expect(itemSelectionKey(item)).toBe(itemSelectionKey({
        ...item, numeroControlePncpAta: '', idCompra: '', codigoUnidadeGerenciadora: item.uasg,
      }));
    });

    describe('pesquisa e exportação', () => {
      it('aceita filtros opcionais vazios ao limpar o formulário', () => {
        expect(searchSchema.safeParse({ codigoPdm: '', codigoCatmat: '', palavraChave: '', esfera: ['F', 'E', 'M'] }).success).toBe(true);
      });

      describe('acesso local à pesquisa', () => {
        it('exige modo local e origem e host exatos', () => {
          const request = (host: string, origin: string) => new NextRequest('http://localhost:3000/api/atas/buscar', { method: 'POST', headers: { host, origin } });
          vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
          expect(isLocalDesktopRequest(request('localhost:3000', 'http://localhost:3000'))).toBe(true);
          expect(isLocalDesktopRequest(request('localhost:3000', 'https://exemplo.invalid'))).toBe(false);
          expect(isLocalDesktopRequest(request('exemplo.invalid:3000', 'http://localhost:3000'))).toBe(false);
          vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '');
          expect(isLocalDesktopRequest(request('localhost:3000', 'http://localhost:3000'))).toBe(false);
          vi.unstubAllEnvs();
        });
      });

      it('exporta cabeçalho na linha 2 e fórmulas na linha 3', async () => {
        const saldo = calcularSaldoAdesaoItem(100, []);
        saldo.statusValidacao = 'validado_sem_adesoes';
        saldo.fonte = 'oficial';
        saldo.saldoDisponivelOrgao = 17;
        const blob = await exportToExcel([
          { ...item, valorUnitarioEstimado: null, saldoAdesao: saldo, quantidadeDesejadaAdesao: 7 },
          { ...item, numeroAta: '00013/2025', numeroAtaRegistroPreco: '00013/2025', numeroItem: '05', numeroItemAta: 5 },
        ], 'consumo');
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await blob.arrayBuffer());
        const sheet = workbook.getWorksheet('Atas - Mat. Consumo')!;
        expect(sheet.getCell('A2').value).toBe('Material');
        expect(sheet.getRow(2).height).toBe(28);
        expect(sheet.getCell('A2').fill).toMatchObject({ fgColor: { argb: 'FF1E40AF' } });
        expect(sheet.getCell('D3').value).toMatchObject({ formula: 'O3' });
        expect(sheet.getCell('G3').value).toMatchObject({ formula: 'F3*D3' });
        expect(sheet.getCell('O3').value).toMatchObject({ formula: 'ROUNDDOWN(N3/2,0)' });
        expect(sheet.getCell('Q3').value).toMatchObject({ formula: expect.stringContaining('IF(P3=""') });
        expect(sheet.getCell('E3').value ?? '').toBe('');
        expect(sheet.getCell('M3').value).toEqual(new Date('2026-12-31T00:00:00Z'));
        expect(sheet.getCell('M3').numFmt).toBe('dd/mm/yyyy');
        expect(sheet.getCell('X2').value).toBe('Qtd. Caronas Solicitada');
        expect(sheet.getCell('X3').value).toBe(0);
        expect(sheet.getCell('Z3').value).toBe(17);
        expect(sheet.getCell('AA2').value).toBe('Saldo Global Informado pelo Portal');
        expect(sheet.getCell('AC2').value).toBe('Status Regularidade/SICAF');
        expect(sheet.getCell('AC3').value).toBe('Regularidade não verificada');
        expect(sheet.getCell('AD3').value).toBe(7);
        expect(sheet.getCell('F3').numFmt).toBe('"R$" #,##0.00');
        expect(sheet.getCell('A4').fill).toMatchObject({ fgColor: { argb: 'FFF8FAFC' } });
        expect(sheet.getCell('G5').value).toMatchObject({ formula: 'SUM(G3:G4)' });
        expect(sheet.autoFilter).toBe('A2:AD4');
      });

      it('cria o modelo institucional preenchido com a seleção atual', async () => {
        const blob = await exportStandardWorkbook([{ ...item, quantidadeDesejadaAdesao: 4 }], 'consumo');
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await blob.arrayBuffer());
        const sheet = workbook.getWorksheet('Atas - Mat. Consumo')!;
        expect(workbook.worksheets.map(worksheet => worksheet.name)).toEqual([
          'Dashboard_Chefia', 'Atas - Mat. Consumo', 'Atas - Mat. Permanente', 'Atas - Contratos',
        ]);
        expect(sheet.getCell('A3').value).toBe("'=ITEM PERIGOSO");
        expect(sheet.getCell('AD2').value).toBe('Qtd. Desejada pelo seu Órgão');
        expect(sheet.getCell('AD3').value).toBe(4);
        expect(sheet.getCell('A2').fill).toMatchObject({ fgColor: { argb: 'FF1E40AF' } });
        expect(sheet.getCell('F3').numFmt).toBe('"R$" #,##0.00');
      });

      it('gera ODS com estrutura compatível, fórmulas e novas colunas de saldo', async () => {
        const saldo = calcularSaldoAdesaoItem(100, []);
        saldo.statusValidacao = 'validado_sem_adesoes';
        saldo.fonte = 'oficial';
        saldo.saldoDisponivelOrgao = 17;
        const blob = await exportToOds([{ ...item, saldoAdesao: saldo }], 'consumo');
        const archive = await JSZip.loadAsync(await blob.arrayBuffer());
        expect(await archive.file('mimetype')?.async('text')).toBe('application/vnd.oasis.opendocument.spreadsheet');
        expect(Object.keys(archive.files)[0]).toBe('mimetype');
        expect(archive.file('styles.xml')).toBeTruthy();
        expect(archive.file('meta.xml')).toBeTruthy();
        expect(archive.file('settings.xml')).toBeTruthy();
        const content = await archive.file('content.xml')!.async('text');
        expect(content).toContain('Qtd. Caronas Solicitada');
        expect(content).toContain('Qtd. Caronas Aceita');
        expect(content).toContain('Status Regularidade/SICAF');
        expect(content).toContain('office:value-type="float" office:value="17"');
        expect(content).toContain('of:[.O3]');
        expect(content).toContain('office:value-type="date"');
      });

      it('não exporta saldo não confirmado como disponibilidade em XLSX ou ODS', async () => {
        const saldo = calcularSaldoAdesaoItem(100, []);
        saldo.statusValidacao = 'fallback_teto_legal';
        saldo.quantidadeAceitaCompleta = false;
        const selected = [{ ...item, saldoAdesao: saldo }];
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await (await exportToExcel(selected, 'consumo')).arrayBuffer());
        expect(workbook.getWorksheet('Atas - Mat. Consumo')!.getCell('Z3').value).toBe('Não confirmado');
        const ods = await JSZip.loadAsync(await (await exportToOds(selected, 'consumo')).arrayBuffer());
        expect(await ods.file('content.xml')!.async('text')).toContain('<text:p>Não confirmado</text:p>');
      });
    });
  });

  it('neutraliza texto que pode virar fórmula', () => {
    const row = mapToConsumoRow(item, 42);
    expect(row.material).toBe("'=ITEM PERIGOSO");
    expect(row.marcaModelo).toBe("'+modelo");
  });

  it('não exporta saldo estimado como disponível ou autorização confirmada', () => {
    const saldo = calcularSaldoAdesao(100, 0);
    const consumo = mapToConsumoRow({ ...item, saldoAdesao: saldo }, 3);
    const permanente = mapToPermanenteRow({ ...item, saldoAdesao: saldo }, 3);
    const contratos = mapToContratoRow({ ...item, saldoAdesao: saldo }, 3);
    expect(consumo.status).toBe('Saldo não confirmado');
    expect(consumo.autorizados).toBe('');
    expect(permanente.status).toBe('Saldo não confirmado');
    expect(contratos.autorizados).toBe('');
  });

  it('formata contato completo e previsível', () => {
    expect(formatContatoPlanilha({ cnpj: '00394494000136', razaoSocial: 'Fornecedor', email: 'a@b.gov.br', telefone: '21999999999' }))
      .toBe('CNPJ: 00394494000136\nRAZÃO SOCIAL: Fornecedor\nE-MAIL: a@b.gov.br\nTELEFONE: 21999999999');
  });
});
