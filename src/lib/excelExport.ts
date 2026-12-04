/**
 * @fileoverview Exportação local client-side de itens ARP selecionados para arquivo `.xlsx`.
 *
 * @module lib/excelExport
 */
import * as ExcelJS from 'exceljs';
import { ARPItem, SheetType } from '@/types';
import { getSheetMapper, rowsToSheetValues } from './sheetMapping';
import { balanceHeaders, balanceValues } from './sheetBalance';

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
  
  // Configurar largura das colunas
  const colWidths = exportHeaders.map(h => Math.max(h.length, 15));
  colWidths.forEach((width, index) => { ws.getColumn(index + 1).width = width; });
  
  // Gerar buffer e converter para Blob
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { 
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' 
  });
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