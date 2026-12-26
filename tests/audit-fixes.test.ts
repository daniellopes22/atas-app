import { describe, expect, it } from 'vitest';
import { calcularSaldoAdesaoItem } from '../src/lib/saldoAdesao';
import { mapToConsumoRow, mapToContratoRow, sanitizeSpreadsheetText } from '../src/lib/sheetMapping';
import type { ARPItem } from '../src/types';

const item = {
  descricaoItem: 'Material', codigoCatmat: '1', marcaModelo: '', numeroCompra: '1',
  numeroAta: '00012/2025', numeroItem: '04', numeroItemAta: 4,
  dataVigenciaFinal: '2026-12-31T00:00:00Z', quantidadeAta: 100,
  valorUnitarioEstimado: 10, valorUnitarioAta: 12.5, uasg: '153178', orgaoNome: 'UFRRJ',
  numeroControlePncpAta: '00394494000136-1-000918/2025-000004',
  numeroControlePncpCompra: '', idCompra: '', codigoModalidadeCompra: '',
  niFornecedor: '00394494000136', nomeRazaoSocialFornecedor: 'Fornecedor',
} as ARPItem;

describe('auditoria 2026-12-25', () => {
  it('fórmula de saldo da planilha respeita os tetos de 50% e 200%', () => {
    // N=quantidade da ata, O=limite por órgão, P=autorizados.
    // A fórmula antiga mostrava 40 com P=60 e -80 com P=180 (N=100).
    expect(mapToConsumoRow(item, 42).saldoAdesao)
      .toBe('=IF(P42="","",MAX(0,MIN(O42,2*N42-P42)))');
    expect(mapToContratoRow(item, 42).saldoAdesao)
      .toBe('=IF(M42="","",MAX(0,MIN(L42,2*K42-M42)))');
  });

  it('não trata negação nem pendência como adesão aprovada', () => {
    const saldo = calcularSaldoAdesaoItem(100, [
      { quantidadeSolicitada: 40, quantidadeAceita: 40, situacao: 'Aguardando autorização' },
      { quantidadeSolicitada: 10, quantidadeAceita: 10, situacao: 'Não autorizada' },
      { quantidadeSolicitada: 5, quantidadeAceita: 5, situacao: 'não aceita' },
      { quantidadeSolicitada: 20, quantidadeAceita: 20, situacao: 'Autorizada' },
    ]);
    expect(saldo.totalQuantidadeAceita).toBe(20);
    expect(saldo.totalQuantidadeSolicitadaPendente).toBe(40);
  });

  it('lê quantidade em formato pt-BR com vírgula decimal', () => {
    const saldo = calcularSaldoAdesaoItem(5000, [
      { quantidadeAceita: '1.234,56', situacao: 'autorizada' },
    ]);
    expect(saldo.totalQuantidadeAceita).toBeCloseTo(1234.56);
    expect(saldo.quantidadeAceitaCompleta).toBe(true);
  });

  it('neutraliza fórmula mesmo com espaços antes do sinal', () => {
    expect(sanitizeSpreadsheetText('  =HYPERLINK("x")')).toBe('\'  =HYPERLINK("x")');
    expect(sanitizeSpreadsheetText('material comum')).toBe('material comum');
    expect(mapToConsumoRow({ ...item, dataVigenciaFinal: '=HYPERLINK("x")' }, 3).validadeAta)
      .toBe('\'=HYPERLINK("x")');
  });
});

import { matchesKeyword } from '../src/lib/api';
import { filterResults, initialResultFilters } from '../src/lib/filterResults';
import { duplicateIndexes } from '../src/lib/sheetDuplicates';
import { isEmailAllowed } from '../src/lib/authAllowlist';
import { HttpGuardError, readJsonBody } from '../src/lib/httpGuard';

describe('especificação do Daniel', () => {
  it('busca ampla encontra pelas especificações da descrição', () => {
    const computador = { ...item, descricaoItem: 'MICROCOMPUTADOR DESKTOP, MEMÓRIA 16 GB, SSD 512GB, PROCESSADOR I7' } as ARPItem;
    expect(matchesKeyword(computador, 'computador 16gb ssd')).toBe(true);
    expect(matchesKeyword(computador, 'computador 32gb')).toBe(false);
    expect(matchesKeyword(computador, 'memoria')).toBe(true);
  });

  it('filtro padrão só mostra órgão que permite adesão', () => {
    const saldoBase = calcularSaldoAdesaoItem(100, []);
    const permite = { ...item, saldoAdesao: { ...saldoBase, aceitaAdesao: true } } as ARPItem;
    const naoPermite = { ...item, saldoAdesao: { ...saldoBase, aceitaAdesao: false } } as ARPItem;
    const desconhecido = { ...item } as ARPItem;
    const result = filterResults([permite, naoPermite, desconhecido], initialResultFilters, '2026-12-25');
    expect(result).toEqual([permite]);
  });

  it('maximoAdesao da fonte limita o teto global', () => {
    const saldo = calcularSaldoAdesaoItem(100, [], undefined, 120);
    expect(saldo.tetoGlobal).toBe(120);
    expect(calcularSaldoAdesaoItem(100, [], undefined, 0).tetoGlobal).toBe(200);
  });

  it('duplicidade considera a UASG: mesma ata de outro órgão não é duplicada', () => {
    const row = Array(24).fill('');
    row[8] = '999999 - Outro órgão'; row[10] = '00012/2025'; row[11] = '4';
    expect(duplicateIndexes([item], [row], 'consumo')).toEqual([]);
    row[8] = '153178 - UFRRJ';
    expect(duplicateIndexes([item], [row], 'consumo')).toEqual([0]);
  });

  it('allowlist de login por domínio e e-mail', () => {
    expect(isEmailAllowed('a@ufrrj.br', '', 'ufrrj.br')).toBe(true);
    expect(isEmailAllowed('a@gmail.com', '', 'ufrrj.br')).toBe(false);
    expect(isEmailAllowed('a@gmail.com', 'a@gmail.com', 'ufrrj.br')).toBe(true);
    expect(isEmailAllowed('a@gmail.com', '', '')).toBe(true);
  });

  it('corpo JSON acima do limite é recusado com 413', async () => {
    const request = new Request('http://localhost/api', {
      method: 'POST', body: JSON.stringify({ texto: 'x'.repeat(2000) }),
      headers: { 'content-type': 'application/json' },
    });
    await expect(readJsonBody(request, 1024)).rejects.toMatchObject({ status: 413 });
    await expect(readJsonBody(new Request('http://localhost/api', { method: 'POST', body: '{' })))
      .rejects.toBeInstanceOf(HttpGuardError);
  });
});

import { calcularEstatisticasPreco } from '../src/lib/precoPraticado';

describe('itens 1 a 6 das APIs', () => {
  it('mediana de preços praticados ignora valores inválidos', () => {
    expect(calcularEstatisticasPreco([10, 20, 30, 0, Number.NaN])).toMatchObject({
      quantidadeAmostras: 3, mediana: 20, menor: 10, maior: 30,
    });
    expect(calcularEstatisticasPreco([]).mediana).toBeNull();
  });

  it('filtro de atas vencendo em até 30 dias', () => {
    const vencendo = { ...item, dataVigenciaFinal: '2027-01-10' } as ARPItem;
    const longe = { ...item, dataVigenciaFinal: '2027-12-10' } as ARPItem;
    const result = filterResults([vencendo, longe],
      { ...initialResultFilters, onlyAcceptsAdhesion: false, maxDays: 30 }, '2026-12-25');
    expect(result).toEqual([vencendo]);
  });
});

import { linhaCsvParaItem, parseCsvLine } from '../src/lib/csvBase';

describe('base local CSV oficial', () => {
  it('parseia linha com aspas e ponto e vírgula dentro do campo', () => {
    expect(parseCsvLine('"a;b";"c""d";e')).toEqual(['a;b', 'c"d', 'e']);
  });

  it('mapeia item do CSV com aceite de adesão da fonte', () => {
    const colunas = ['numero_ata_registro_preco', 'codigo_unidade_gerenciadora', 'nome_unidade_gerenciadora', 'numero_controle_pncp_ata', 'numero_item', 'codigo_item', 'descricao_item', 'tipo_item', 'data_vigencia_inicial', 'data_vigencia_final', 'quantidade_homologada_item', 'valor_unitario', 'valor_total', 'ni_fornecedor', 'nome_razao_social_fornecedor', 'maximo_adesao', 'aceita_adesao', 'item_excluido'];
    const valores = ['00001/2026', '112408', 'HFA', '03277610000125-1-000541/2025-000001', '00019', '470960', 'ELETRODO', 'Material', '2026-01-02', '2027-01-02', '40', '3662.45', '146498', '10494677000187', 'UNIAO MEDICA', '80', 'True', 'False'];
    const item = linhaCsvParaItem(colunas, valores);
    expect(item?.aceitaAdesaoFonte).toBe(true);
    expect(item?.codigoCatmat).toBe('470960');
    expect(item?.valorUnitarioAta).toBe(3662.45);
  });
});
