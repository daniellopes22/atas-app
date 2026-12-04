import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  token: vi.fn(),
  rows: vi.fn(),
  append: vi.fn(),
}));
vi.mock('@/lib/serverAuth', () => ({ getServerAccessToken: mocks.token }));
vi.mock('@/lib/googleSheets', () => ({
  getExistingRows: mocks.rows,
  appendRowsToSheet: mocks.append,
  getSpreadsheetSheets: vi.fn(),
}));
vi.mock('@/lib/microsoftGraph', () => ({
  getExistingRows: vi.fn(),
  appendRowsToExcel: vi.fn(),
  getSpreadsheetSheets: vi.fn(),
}));

import { POST } from '../src/app/api/planilha/escrever/route';

const item = {
  numeroControlePncpAta: '00394494000136-1-000918/2025-000004',
  numeroAtaRegistroPreco: '12/2025', numeroItem: '4', numeroItemAta: 4, idCompra: '',
  niFornecedor: '', nomeRazaoSocialFornecedor: '', descricaoItem: 'Item', codigoCatmat: '',
  marcaModelo: '', valorUnitarioEstimado: null, valorUnitarioAta: 1, quantidadeAta: 10,
  uasg: '153178', orgaoNome: 'Órgão', codigoUnidadeGerenciadora: '153178',
  numeroCompra: '', numeroAta: '12/2025', dataVigenciaFinal: '2026-12-31',
};

function request(duplicateAction: 'check' | 'skip' | 'include' = 'check') {
  return new NextRequest('http://localhost:3000/api/planilha/escrever', {
    method: 'POST',
    body: JSON.stringify({
      items: [item, { ...item, numeroAta: '13/2025' }], sheetType: 'consumo',
      sheetName: 'Atas - Mat. Consumo', spreadsheetId: 'arquivo', provider: 'google', duplicateAction,
    }),
  });
}

describe('escrita na planilha', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.token.mockResolvedValue('token');
    const row = Array(23).fill('');
    row[10] = '00012/2025';
    row[11] = '04';
    mocks.rows.mockResolvedValue([row]);
    mocks.append.mockResolvedValue({ success: true, updatedRows: 1 });
  });

  it('não escreve sem confirmação quando há duplicidade', async () => {
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect((await response.json()).duplicates).toEqual([{ index: 0, numeroAta: '12/2025', numeroItem: 4 }]);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it('verifica novamente e ignora apenas os duplicados', async () => {
    const response = await POST(request('skip'));
    expect((await response.json()).success).toBe(true);
    expect(mocks.append.mock.calls[0][3]).toEqual([{ ...item, numeroAta: '13/2025' }]);
  });

  it('não grava quando a verificação falha', async () => {
    mocks.rows.mockRejectedValue(new Error('Falha ao ler'));
    const response = await POST(request('include'));
    expect(response.status).toBe(500);
    expect(mocks.append).not.toHaveBeenCalled();
  });
});
