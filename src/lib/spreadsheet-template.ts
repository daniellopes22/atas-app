/**
 * @fileoverview Gerador em memória da planilha institucional padrão (`.xlsx`)
 * compatível com Google Sheets, Excel Online e Microsoft Excel desktop.
 *
 * @module lib/spreadsheet-template
 * @description Constrói um workbook com 4 abas:
 * 1. `Dashboard_Chefia` — painel consolidado com fórmulas em inglês (`COUNTA`, `COUNTIF`, `COUNTIFS`, `SUM`, `TODAY`).
 * 2. `Atas - Mat. Consumo`
 * 3. `Atas - Mat. Permanente`
 * 4. `Atas - Contratos`
 */

import * as ExcelJS from 'exceljs';
import { getConsumoHeaders, getPermanenteHeaders, getContratoHeaders } from './sheetMapping';

const NAVY = '1E3A8A';
const LIGHT_BLUE = 'E8EEF7';
const WHITE = 'FFFFFF';
const FFWHITE = `FF${WHITE}`;

/** Cabeçalhos padrão das abas operacionais de atas */
const DATA_HEADERS = [
  'ID Controle (PNCP-Item)',
  'Status Vigência',
  'Órgão Gerenciador (UASG)',
  'Nº Ata / Pregão',
  'Código PDM/CATMAT',
  'Descrição do Item',
  'Unidade',
  'Qtd. Homologada',
  'Limite Carona Órgão (50%)',
  'Saldo Disponível Real',
  'Valor Unitário',
  'Valor Total Disponível',
  'Fim da Vigência',
  'Fornecedor & Contatos (BrasilAPI)',
  'Link Ata PNCP',
  'Link Proposta Comprasnet',
  'Data Inclusão',
];

/**
 * Aplica estilização institucional azul-marinho na linha de cabeçalho.
 *
 * @param {ExcelJS.Worksheet} worksheet - Aba alvo do ExcelJS
 * @param {number} rowNumber - Índice 1-based da linha de cabeçalho
 */
function styleHeaderRow(worksheet: ExcelJS.Worksheet, rowNumber: number) {
  const row = worksheet.getRow(rowNumber);
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY}` } };
    cell.font = { bold: true, color: { argb: FFWHITE }, size: 11 };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF9CA3AF' } },
      bottom: { style: 'thin', color: { argb: 'FF9CA3AF' } },
      left: { style: 'thin', color: { argb: 'FF9CA3AF' } },
      right: { style: 'thin', color: { argb: 'FF9CA3AF' } },
    };
  });
  row.height = 30;
}

/**
 * Aplica bordas suaves, alinhamento superior com quebra de texto e zebra opcional em linhas de dados.
 *
 * @param {ExcelJS.Worksheet} worksheet - Aba alvo do ExcelJS
 * @param {number} rowNumber - Índice 1-based da linha
 * @param {boolean} [isAlternate=false] - Aplica preenchimento cinza claro alternado quando `true`
 */
function styleDataRow(worksheet: ExcelJS.Worksheet, rowNumber: number, isAlternate = false) {
  const row = worksheet.getRow(rowNumber);
  row.eachCell((cell) => {
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
    };
    if (isAlternate) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
    }
    cell.alignment = { vertical: 'top', wrapText: true };
  });
}

/**
 * Constrói o workbook `ExcelJS.Workbook` completo com dashboard gerencial e três abas operacionais.
 *
 * @description Fórmulas são gravadas em inglês (padrão OpenXML) para garantir avaliação correta tanto
 * no Google Sheets quanto no Excel Online independentemente do locale da conta do usuário.
 * Inclui painéis congelados (`views`) e autofiltro nas 4 abas.
 *
 * @returns {ExcelJS.Workbook} Instância pronta para serialização em buffer
 */
export function buildStandardWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Pesquisa de Atas RP';
  wb.lastModifiedBy = 'Pesquisa de Atas RP';
  wb.created = new Date();
  wb.modified = new Date();

  // ========================================================
  // Aba 1 — Dashboard_Chefia
  // ========================================================
  const dashboard = wb.addWorksheet('Dashboard_Chefia');
  dashboard.columns = [
    { header: 'Categoria', key: 'categoria', width: 26 },
    { header: 'Total Itens Mapeados', key: 'total', width: 22 },
    { header: 'Itens Vigentes', key: 'vigentes', width: 18 },
    { header: 'Vencendo em até 60 dias', key: 'vencendo', width: 24 },
    { header: 'Valor Global Disponível (R$)', key: 'valor', width: 26 },
  ];

  dashboard.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY}` } };
    cell.font = { bold: true, color: { argb: FFWHITE }, size: 12 };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  dashboard.getRow(1).height = 24;

  const categorias = ['Mat. Consumo', 'Mat. Permanente', 'Contratos'];
  let rowIdx = 2;
  for (const cat of categorias) {
    const sheetRef = `'Atas - ${cat}'`;
    const validity = cat === 'Mat. Consumo' ? 'M' : cat === 'Mat. Permanente' ? 'L' : 'J';
    const total = cat === 'Contratos' ? 'E' : 'G';
    const r = dashboard.getRow(rowIdx);
    r.getCell('categoria').value = cat;
    r.getCell('total').value = { formula: `COUNTA(${sheetRef}!A:A)-1` };
    r.getCell('vigentes').value = { formula: `COUNTIF(${sheetRef}!${validity}:${validity},">="&TODAY())` };
    r.getCell('vencendo').value = {
      formula: `COUNTIFS(${sheetRef}!${validity}:${validity},">="&TODAY(),${sheetRef}!${validity}:${validity},"<="&TODAY()+60)`,
    };
    r.getCell('valor').value = { formula: `SUM(${sheetRef}!${total}:${total})` };
    r.getCell('valor').numFmt = '"R$" #,##0.00';
    styleDataRow(dashboard, rowIdx, rowIdx % 2 === 0);
    rowIdx++;
  }

  // Totais
  const totalRow = dashboard.getRow(rowIdx);
  totalRow.getCell('categoria').value = 'TOTAL GERAL';
  totalRow.getCell('total').value = { formula: `SUM(B2:B${rowIdx - 1})` };
  totalRow.getCell('vigentes').value = { formula: `SUM(C2:C${rowIdx - 1})` };
  totalRow.getCell('vencendo').value = { formula: `SUM(D2:D${rowIdx - 1})` };
  totalRow.getCell('valor').value = { formula: `SUM(E2:E${rowIdx - 1})` };
  totalRow.getCell('valor').numFmt = '"R$" #,##0.00';
  totalRow.eachCell((cell) => {
    cell.font = { bold: true, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${LIGHT_BLUE}` } };
    cell.border = {
      top: { style: 'medium', color: { argb: `FF${NAVY}` } },
      bottom: { style: 'medium', color: { argb: `FF${NAVY}` } },
      left: { style: 'thin', color: { argb: 'FF9CA3AF' } },
      right: { style: 'thin', color: { argb: 'FF9CA3AF' } },
    };
  });

  dashboard.views = [];

  // ========================================================
  // Abas 2, 3, 4 — Dados
  // ========================================================
  const sheetConfigs: Array<{ name: string; headers: string[] }> = [
    { name: 'Atas - Mat. Consumo', headers: getConsumoHeaders() },
    { name: 'Atas - Mat. Permanente', headers: getPermanenteHeaders() },
    { name: 'Atas - Contratos', headers: getContratoHeaders() },
  ];

  for (const { name, headers } of sheetConfigs) {
    const ws = wb.addWorksheet(name);
    ws.columns = headers.map((header, i) => ({ key: `col${i}`, width: header === 'Material' ? 46 : 22 }));
    ws.getRow(2).values = headers;
    styleHeaderRow(ws, 2);

    ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 2, showGridLines: true }];
    ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: headers.length } };
  }

  return wb;
}

/**
 * Serializa o workbook institucional padrão em um `Buffer` binário `.xlsx` em memória.
 *
 * @returns {Promise<Buffer>} Conteúdo binário pronto para upload no Google Drive/OneDrive ou download HTTP
 */
export async function generateStandardWorkbookBuffer(): Promise<Buffer> {
  const wb = buildStandardWorkbook();
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/**
 * Retorna os nomes exatos das quatro abas criadas na planilha padrão.
 *
 * @returns {string[]} Lista ordenada de nomes das abas
 */
export function getStandardSheetNames(): string[] {
  return ['Dashboard_Chefia', 'Atas - Mat. Consumo', 'Atas - Mat. Permanente', 'Atas - Contratos'];
}
