/**
 * @fileoverview Exportação local client-side de itens ARP selecionados para arquivo `.xlsx`.
 *
 * @module lib/excelExport
 */
import * as ExcelJS from 'exceljs';
import { ARPItem, SheetType } from '@/types';
import { getSheetMapper, rowsToSheetValues } from './sheetMapping';
import { balanceHeaders, balanceValues } from './sheetBalance';
import { buildStandardWorkbook } from './spreadsheet-template';

const excelMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const border = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } };
const currencyFormat = '"R$" #,##0.00';
const currencyColumns: Record<SheetType, number[]> = {
  consumo: [5, 6, 7],
  permanente: [6, 7],
  contratos: [4, 5],
};
const quantityColumns: Record<SheetType, number[]> = {
  consumo: [4, 14, 15, 16, 17],
  permanente: [4, 5],
  contratos: [3, 11, 12, 13, 14],
};
const totalColumns: Record<SheetType, number> = {
  consumo: 7,
  permanente: 7,
  contratos: 5,
};

const sheetNames: Record<SheetType, string> = {
  consumo: 'Atas - Mat. Consumo',
  permanente: 'Atas - Mat. Permanente',
  contratos: 'Atas - Contratos',
};

/**
 * Gera o modelo institucional completo, preenchendo a aba escolhida com os itens atuais.
 */
export async function exportStandardWorkbook(items: ARPItem[], type: SheetType): Promise<Blob> {
  const workbook = buildStandardWorkbook();
  const worksheet = workbook.getWorksheet(sheetNames[type]);
  if (!worksheet) throw new Error('A aba de destino não foi encontrada no modelo.');

  const { map, headers } = getSheetMapper(type);
  const exportHeaders = [...headers, ...balanceHeaders];
  const headerRow = worksheet.getRow(2);
  balanceHeaders.forEach((value, index) => {
    const column = headers.length + index + 1;
    const cell = headerRow.getCell(column);
    cell.value = value;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = { top: border, right: border, bottom: border, left: border };
    worksheet.getColumn(column).width = Math.min(42, Math.max(22, value.length + 2));
  });
  const mappedRows = items.map((item, index) => map(item, index + 3));
  const rows = rowsToSheetValues(mappedRows, headers)
    .map((row, index) => [...row, ...balanceValues(items[index])]);
  const formulaColumns = type === 'consumo' ? [3, 6, 7, 14, 16] : type === 'permanente' ? [4, 6] : [2, 4, 11, 13];
  const validityColumn = type === 'consumo' ? 12 : type === 'permanente' ? 11 : 9;
  const descriptionColumn = type === 'permanente' ? 2 : 1;

  rows.forEach((row, rowIndex) => {
    const excelRow = worksheet.getRow(rowIndex + 3);
    row.forEach((value, columnIndex) => {
      const cell = excelRow.getCell(columnIndex + 1);
      if (columnIndex === validityColumn && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const date = new Date(`${value}T00:00:00Z`);
        if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) {
          cell.value = date;
          cell.numFmt = 'dd/mm/yyyy';
        } else {
          cell.value = value;
        }
      } else {
        cell.value = formulaColumns.includes(columnIndex) && typeof value === 'string' && value.startsWith('=')
          ? { formula: value.slice(1) }
          : value;
      }
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = { top: border, right: border, bottom: border, left: border };
      if (rowIndex % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      if (currencyColumns[type].includes(columnIndex + 1)) cell.numFmt = currencyFormat;
      if (quantityColumns[type].includes(columnIndex + 1)) cell.numFmt = '#,##0';

      const contentWidth = String(value ?? '').length + 2;
      const column = worksheet.getColumn(columnIndex + 1);
      column.width = columnIndex + 1 === descriptionColumn
        ? 46
        : Math.min(60, Math.max(column.width || 14, contentWidth, 14));
    });
    excelRow.height = Math.min(60, Math.max(24, Math.ceil(String(row[descriptionColumn - 1] ?? '').length / 48) * 15));
  });

  worksheet.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: rows.length + 2, column: exportHeaders.length },
  };
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: excelMimeType });
}

/**
 * Converte uma lista de `ARPItem` em um `Blob` binário `.xlsx` pronto para download no navegador.
 *
 * @param {ARPItem[]} items - Itens ARP selecionados pelo usuário
 * @param {SheetType} type - Tipo de aba que define cabeçalhos e colunas
 * @returns {Blob} Blob MIME `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
 */
export async function exportToExcel(
  items: ARPItem[],
  type: SheetType
): Promise<Blob> {
  const { map, headers } = getSheetMapper(type);
  const exportHeaders = [...headers, ...balanceHeaders];
  
  // Mapear itens para linhas da planilha
  const mappedRows = items.map((item, index) => map(item, index + 3));
  const rows = rowsToSheetValues(mappedRows, headers).map((row, index) => [...row, ...balanceValues(items[index])]);

  // Criar workbook
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;
  wb.creator = 'Pesquisa de Atas RP';
  const ws = wb.addWorksheet(type === 'consumo' ? 'Atas - Mat. Consumo' :
    type === 'permanente' ? 'Atas - Mat. Permanente' : 'Atas - Contratos');
  ws.addRow([]);
  ws.addRow(exportHeaders);
  const formulaColumns = type === 'consumo' ? [3, 6, 7, 14, 16] : type === 'permanente' ? [4, 6] : [2, 4, 11, 13];
  const validityColumn = type === 'consumo' ? 12 : type === 'permanente' ? 11 : 9;
  rows.forEach((row, rowIndex) => {
    row.forEach((value, column) => {
      const cell = ws.getRow(rowIndex + 3).getCell(column + 1);
      if (column === validityColumn && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const date = new Date(`${value}T00:00:00Z`);
        if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) {
          cell.value = date;
          cell.numFmt = 'dd/mm/yyyy';
          return;
        }
      }
      cell.value =
        formulaColumns.includes(column) && typeof value === 'string' && value.startsWith('=')
          ? { formula: value.slice(1) }
          : value;
    });
  });

  const header = ws.getRow(2);
  header.height = 28;
  for (let column = 1; column <= exportHeaders.length; column++) {
    const cell = header.getCell(column);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = { top: border, right: border, bottom: border, left: border };
  }

  rows.forEach((row, rowIndex) => {
    const excelRow = ws.getRow(rowIndex + 3);
    excelRow.height = Math.min(60, Math.max(24, Math.ceil(String(row[0] ?? '').length / 48) * 15));
    for (let column = 1; column <= exportHeaders.length; column++) {
      const cell = excelRow.getCell(column);
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = { top: border, right: border, bottom: border, left: border };
      if (rowIndex % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      if (currencyColumns[type].includes(column)) cell.numFmt = currencyFormat;
      if (quantityColumns[type].includes(column)) cell.numFmt = '#,##0';
    }
  });

  if (rows.length) {
    const totalRowNumber = rows.length + 3;
    const totalRow = ws.getRow(totalRowNumber);
    totalRow.getCell(1).value = 'TOTAL GERAL';
    const totalColumn = totalColumns[type];
    totalRow.getCell(totalColumn).value = { formula: `SUM(${ws.getColumn(totalColumn).letter}3:${ws.getColumn(totalColumn).letter}${totalRowNumber - 1})` };
    for (let column = 1; column <= exportHeaders.length; column++) {
      const cell = totalRow.getCell(column);
      cell.font = { bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
      cell.border = { top: { style: 'medium', color: { argb: 'FF1E40AF' } }, right: border, bottom: border, left: border };
      cell.alignment = { vertical: 'middle', wrapText: true };
    }
    totalRow.getCell(totalColumn).numFmt = currencyFormat;
  }

  ws.views = [{ state: 'frozen', ySplit: 2 }];
  ws.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: rows.length + 2, column: exportHeaders.length },
  };
  const descriptionColumn = type === 'permanente' ? 2 : 1;
  exportHeaders.forEach((columnHeader, index) => {
    let width = columnHeader.length + 2;
    rows.forEach(row => {
      width = Math.max(width, String(row[index] ?? '').length + 2);
    });
    ws.getColumn(index + 1).width = index + 1 === descriptionColumn
      ? 46
      : Math.min(60, Math.max(14, width));
  });

  // Gerar buffer e converter para Blob
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: excelMimeType });
}

/**
 * Dispara o download de um `Blob` no navegador criando e revogando uma Object URL temporária.
 *
 * @param {Blob} blob - Conteúdo binário gerado por `exportToExcel`
 * @param {string} filename - Nome do arquivo exibido no diálogo de download
 */
export function downloadExcel(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}