/**
 * @fileoverview Adaptador Microsoft Graph API v1.0 para OneDrive / SharePoint Excel Online.
 *
 * @module lib/microsoftGraph
 * @description Realiza listagem de pastas de trabalho `.xlsx/.xls/.xlsm`, leitura de abas
 * e escrita incremental via `PATCH .../workbook/worksheets('{sheet}')/range(...)` com timeout de 15s.
 */
import { ARPItem, SheetType, ConnectedSpreadsheet } from '@/types';
import { getSheetMapper, rowsToSheetValues } from './sheetMapping';

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const fetchOptions = () => ({ signal: AbortSignal.timeout(15_000) });

/**
 * Lista planilhas Excel entre os 100 itens mais recentes da raiz do OneDrive.
 *
 * @param {string} accessToken - Access token OAuth 2.0 Microsoft Graph (`Files.ReadWrite`)
 * @returns {Promise<ConnectedSpreadsheet[]>} Lista de arquivos compatíveis ou array vazio em falha
 */
export async function listUserSpreadsheets(accessToken: string): Promise<ConnectedSpreadsheet[]> {
  
  try {
    const response = await fetch(
      `${GRAPH_BASE}/me/drive/root/children?$orderby=lastModifiedDateTime desc&$top=100`,
      { ...fetchOptions(), headers: { 'Authorization': `Bearer ${accessToken}` } }
    );
    
    if (!response.ok) throw new Error(`Não foi possível listar os arquivos (HTTP ${response.status}).`);
    
    const data = (await response.json()) as {
      value: Array<{ id: string; name: string; file?: object; parentReference?: { driveId?: string } }>;
    };
    return data.value.filter(item => item.file && /\.xlsx$/i.test(item.name)).map((item) => ({
      id: item.id,
      name: item.name,
      provider: 'microsoft',
      sheets: [],
      driveId: item.parentReference?.driveId,
    }));
  } catch (error) {
    console.error('Erro ao listar arquivos Excel:', error);
    throw error;
  }
}

/**
 * Lista os nomes das abas (worksheets) de um arquivo Excel no OneDrive ou SharePoint.
 *
 * @param {string} accessToken - Access token OAuth 2.0 Microsoft Graph
 * @param {string} fileId - ID do DriveItem
 * @param {string} [driveId] - ID do Drive (opcional, necessário para bibliotecas SharePoint)
 * @returns {Promise<string[]>} Nomes das abas ou array vazio em caso de falha
 */
export async function getSpreadsheetSheets(accessToken: string, fileId: string, driveId?: string): Promise<string[]> {
  
  try {
    const base = driveId 
      ? `${GRAPH_BASE}/drives/${driveId}/items/${fileId}/workbook/worksheets`
      : `${GRAPH_BASE}/me/drive/items/${fileId}/workbook/worksheets`;
    
    const response = await fetch(base, {
      ...fetchOptions(), headers: { 'Authorization': `Bearer ${accessToken}` },
    });
    
    if (!response.ok) throw new Error(`Não foi possível listar as abas (HTTP ${response.status}).`);
    
    const data = (await response.json()) as { value: Array<{ name: string }> };
    return data.value.map((s) => s.name);
  } catch (error) {
    console.error('Erro ao listar abas:', error);
    throw error;
  }

}

export async function getExistingRows(accessToken: string, fileId: string, sheetName: string, driveId?: string): Promise<unknown[][]> {
  const base = driveId
    ? `${GRAPH_BASE}/drives/${driveId}/items/${fileId}/workbook/worksheets('${sheetName}')`
    : `${GRAPH_BASE}/me/drive/items/${fileId}/workbook/worksheets('${sheetName}')`;
  const response = await fetch(`${base}/usedRange(valuesOnly=true)?$select=rowIndex,columnIndex,values`, {
    ...fetchOptions(), headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`Não foi possível verificar os itens existentes (HTTP ${response.status}).`);
  const data = await response.json() as { rowIndex: number; columnIndex: number; values: unknown[][] };
  if (!Number.isInteger(data.rowIndex) || !Number.isInteger(data.columnIndex) || !Array.isArray(data.values)) {
    throw new Error('A planilha retornou dados incompletos para verificação.');
  }
  return data.values
    .filter((_, index) => data.rowIndex + index >= 2)
    .map(row => [...Array(data.columnIndex).fill(''), ...row]);
}

/**
 * Anexa linhas mapeadas ao final do `usedRange` de uma aba no Excel Online via Microsoft Graph.
 *
 * @param {string} accessToken - Access token OAuth 2.0 Microsoft Graph
 * @param {string} fileId - ID do arquivo Excel
 * @param {string} sheetName - Nome da aba de destino
 * @param {ARPItem[]} items - Itens ARP a gravar
 * @param {SheetType} type - Tipo de aba para seleção de mapper/colunas
 * @param {string} [driveId] - ID do drive SharePoint, se aplicável
 * @returns {Promise<{ success: boolean; updatedRows?: number; error?: string }>} Resultado da gravação
 */
export async function appendRowsToExcel(
  accessToken: string,
  fileId: string,
  sheetName: string,
  items: ARPItem[],
  type: SheetType,
  driveId?: string
): Promise<{ success: boolean; updatedRows?: number; updatedRange?: string; error?: string }> {
  try {
    const { headers, map } = getSheetMapper(type);
    const base = driveId 
      ? `${GRAPH_BASE}/drives/${driveId}/items/${fileId}/workbook/worksheets('${sheetName}')`
      : `${GRAPH_BASE}/me/drive/items/${fileId}/workbook/worksheets('${sheetName}')`;

    // Ler range atual para encontrar próxima linha
    const rangeUrl = `${base}/usedRange`;
    const rangeResponse = await fetch(rangeUrl, {
      ...fetchOptions(), headers: { 'Authorization': `Bearer ${accessToken}` },
    });

    let startRow = 1;
    if (rangeResponse.ok) {
      const data = await rangeResponse.json();
      startRow = Math.max(3, (data.rowIndex || 0) + (data.rowCount || 0) + 1);
    } else if (rangeResponse.status === 404) {
      throw new Error('A aba de destino não foi encontrada.');
    } else {
      throw new Error(`Erro ao ler planilha: ${rangeResponse.statusText}`);
    }

    // Converter linhas para formato Excel
    const rows = items.map((item, index) => map(item, startRow + index));
    const values = rowsToSheetValues(rows, headers);

    // Preparar range para escrita
    const colCount = headers.length;
    const endCol = toExcelColumnName(colCount);
    const rangeAddress = `${sheetName}!A${startRow}:${endCol}${startRow + values.length - 1}`;
    
    // Se for primeira linha, incluir cabeçalho
    const formulaColumns = type === 'consumo' ? [3, 6, 7, 14, 16] : type === 'permanente' ? [4, 6] : [2, 4, 11, 13];
    const writeValues = values.map(row => row.map((value, index) => formulaColumns.includes(index) ? null : value));
    const formulas = values.map(row => row.map((value, index) => formulaColumns.includes(index) ? value : null));

    const writeUrl = `${base}/range(address='${rangeAddress}')`;
    const writeResponse = await fetch(writeUrl, {
      method: 'PATCH',
      ...fetchOptions(),
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: writeValues, formulas }),
    });

    if (!writeResponse.ok) {
      console.error('Erro ao escrever no Excel:', writeResponse.status, await writeResponse.text());
      throw new Error('Não foi possível gravar no Excel Online agora.');
    }

    return {
      success: true,
      updatedRows: items.length,
      updatedRange: rangeAddress,
    };
  } catch (error: unknown) {
    console.error('Erro ao escrever no Excel Online:', error);
    return {
      success: false,
      error: 'Não foi possível gravar no Excel Online agora.',
    };
  }
}

/**
 * Converte um índice de coluna 1-based em notação alfabética do Excel (ex: `1 -> A`, `27 -> AA`).
 *
 * @param {number} columnNumber - Número da coluna (1-based)
 * @returns {string} Letra(s) da coluna no formato A1
 */
function toExcelColumnName(columnNumber: number): string {
  let column = '';
  while (columnNumber > 0) {
    const remainder = (columnNumber - 1) % 26;
    column = String.fromCharCode(65 + remainder) + column;
    columnNumber = Math.floor((columnNumber - 1) / 26);
  }
  return column;
}