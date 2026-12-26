/**
 * @module lib/existingSpreadsheetImport
 * Importação de itens de planilha existente para a seleção.
 */
import JSZip from 'jszip';
import type { ARPItem, SheetType } from '@/types';
import { getSheetMapper } from './sheetMapping';
import { updateExistingOds } from './existingOds';
import { updateExistingXlsx } from './existingXlsx';

const TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
const MAX_ROWS = 100000;
const MAX_COLUMNS = 200;

const sheetNames: Record<SheetType, string> = {
  consumo: 'Atas - Mat. Consumo',
  permanente: 'Atas - Mat. Permanente',
  contratos: 'Atas - Contratos',
};

const columns: Record<SheetType, {
  material: number; catmat?: number; brand: number; value: number; uasg: number;
  purchase: number; ata: number; item: number; validity: number; quantity: number;
  supplier: number; link?: number;
}> = {
  consumo: { material: 0, catmat: 1, brand: 2, value: 5, uasg: 8, purchase: 9, ata: 10, item: 11, validity: 12, quantity: 13, supplier: 17, link: 18 },
  permanente: { material: 1, brand: 2, value: 5, uasg: 7, purchase: 8, ata: 9, item: 10, validity: 11, quantity: 3, supplier: 13, link: 0 },
  contratos: { material: 0, brand: 1, value: 3, uasg: 5, purchase: 6, ata: 7, item: 8, validity: 9, quantity: 10, supplier: 15, link: 18 },
};

export interface ImportedSpreadsheetItems {
  items: ARPItem[];
  skippedRows: number[];
}

function text(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (value && typeof value === 'object' && 'text' in value && typeof value.text === 'string') return value.text.trim();
  return '';
}

function href(value: unknown): string {
  if (value && typeof value === 'object' && 'hyperlink' in value && typeof value.hyperlink === 'string') return value.hyperlink;
  return text(value);
}

function digits(value: string): string {
  return value.replace(/\D/g, '');
}

function number(value: string): number {
  const compact = value.replace(/\s/g, '');
  // Célula numérica 1.234 chega como "1.234" e é decimal; milhar pt-BR só é
  // inequívoco com vírgula decimal ("1.234,56") ou vários grupos ("1.234.567").
  const normalized = compact.includes(',')
    ? compact.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3}){2,}$/.test(compact)
      ? compact.replace(/\./g, '')
      : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function importedItem(row: string[], type: SheetType): ARPItem | null {
  const col = columns[type];
  const ata = row[col.ata] || '';
  const itemNumber = digits(row[col.item] || '');
  const uasgText = row[col.uasg] || '';
  const uasg = /^\s*(\d{1,6})\b/.exec(uasgText)?.[1] || '';
  if (!ata || !itemNumber || !uasg || !row[col.material]) return null;

  const contact = row[col.supplier] || '';
  const ids = [...new Set((contact.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g) || []).map(digits))];
  const cnpj = ids.length === 1 ? ids[0] : '';
  const ataNumber = ata.replace(/^'/, '');
  const validity = row[col.validity] || '';
  const quantity = number(row[col.quantity] || '');
  const value = number(row[col.value] || '');
  const pncpLink = col.link === undefined ? '' : row[col.link] || '';
  const catmat = col.catmat === undefined ? '' : digits(row[col.catmat] || '');
  const purchase = row[col.purchase] || '';

  return {
    numeroControlePncpAta: '',
    numeroAtaRegistroPreco: ataNumber,
    numeroItem: itemNumber,
    codigoItem: Number(catmat) || 0,
    descricaoItem: row[col.material].replace(/^'/, ''),
    tipoItem: 'Material',
    quantidadeHomologadaItem: quantity,
    classificacaoFornecedor: '',
    niFornecedor: cnpj,
    nomeRazaoSocialFornecedor: contact.replace(/^CNPJ\s*:?\s*[\d./-]+\s*[-–:]?\s*/i, ''),
    quantidadeHomologadaVencedor: quantity,
    valorUnitario: value,
    valorTotal: quantity * value,
    maximoAdesao: 0,
    nomeUnidadeGerenciadora: uasgText.replace(/^\s*\d{1,6}\s*[-–]?\s*/, ''),
    nomeModalidadeCompra: '',
    idCompra: '',
    numeroControlePncpCompra: '',
    dataHoraInclusao: '',
    dataHoraAtualizacao: '',
    quantidadeEmpenhada: 0,
    percentualMaiorDesconto: 0,
    situacaoSicaf: '',
    dataHoraExclusao: '',
    itemExcluido: false,
    codigoPdm: Number(catmat) || 0,
    nomePdm: '',
    codigoUnidadeGerenciadora: uasg,
    numeroCompra: purchase,
    anoCompra: '',
    codigoModalidadeCompra: '',
    dataAssinatura: '',
    dataVigenciaInicial: '',
    dataVigenciaFinal: validity,
    ...(pncpLink.startsWith('https://pncp.gov.br/') ? { linkAtaPncp: pncpLink } : {}),
    numeroAta: ataNumber,
    numeroItemAta: Number(itemNumber) || 0,
    codigoPdmStr: catmat,
    codigoCatmat: catmat,
    marcaModelo: row[col.brand] || '',
    valorUnitarioEstimado: null,
    valorUnitarioAta: value,
    quantidadeAta: quantity,
    uasg,
    orgaoNome: uasgText.replace(/^\s*\d{1,6}\s*[-–]?\s*/, ''),
    esfera: undefined,
    ...(cnpj ? { contatoFornecedor: { cnpj, razaoSocial: contact } } : {}),
  };
}

function headerName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/unitario/g, 'unit').replace(/pncp/g, '').replace(/[^a-z0-9]/g, '');
}

function odsCellText(cell: Element | undefined): string {
  if (!cell || cell.localName !== 'table-cell' || cell.hasAttributeNS(TABLE, 'formula')) return '';
  const link = cell.getElementsByTagNameNS('*', 'a').item(0);
  if (link) {
    const url = link.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
    if (url.startsWith('https://pncp.gov.br/')) return url;
  }
  const paragraphs = Array.from(cell.getElementsByTagNameNS(TEXT, 'p'));
  if (!paragraphs.length) return cell.getAttributeNS(OFFICE, 'date-value') ||
    cell.getAttributeNS(OFFICE, 'value') || cell.getAttributeNS(OFFICE, 'string-value') || '';
  return paragraphs.map(p => p.textContent || '').join(' ').trim();
}

function repeat(element: Element, attribute: string, limit: number): number {
  const value = element.getAttributeNS(TABLE, attribute);
  if (value === null) return 1;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > limit) throw new Error('A planilha contém repetições fora do limite permitido.');
  return Number(value);
}

async function odsRows(buffer: ArrayBuffer, type: SheetType): Promise<string[][]> {
  await updateExistingOds(buffer, type, [], 'append');
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file('content.xml')!.async('string');
  if (/<!DOCTYPE/i.test(xml)) throw new Error('A planilha contém conteúdo que não pode ser lido com segurança.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const sheet = Array.from(doc.getElementsByTagNameNS(TABLE, 'table')).find(node =>
    node.getAttributeNS(TABLE, 'name') === sheetNames[type]);
  if (!sheet) throw new Error(`A aba "${sheetNames[type]}" não foi encontrada.`);

  const rows: string[][] = [];
  let rowNumber = 0;
  const merged: Array<{ row: number; column: number; rows: number; columns: number; value: string }> = [];
  for (const row of Array.from(sheet.getElementsByTagNameNS(TABLE, 'table-row'))) {
    if (row.parentElement?.namespaceURI === TABLE && row.parentElement.localName !== 'table') continue;
    const rowRepeat = repeat(row, 'number-rows-repeated', MAX_ROWS);
    if (rowNumber + rowRepeat > MAX_ROWS) throw new Error('A aba excede o limite de leitura permitido.');
    const cells = Array.from(row.children).filter(cell => cell.namespaceURI === TABLE &&
      ['table-cell', 'covered-table-cell'].includes(cell.localName));
    const values: string[] = [];
    let column = 0;
    for (const cell of cells) {
      const count = repeat(cell, 'number-columns-repeated', MAX_COLUMNS);
      if (column + count > MAX_COLUMNS) throw new Error('A aba excede o limite de colunas permitido.');
      const value = odsCellText(cell);
      for (let offset = 0; offset < count; offset++) values[column + offset] = value;
      const rowSpan = Number(cell.getAttributeNS(TABLE, 'number-rows-spanned') || 1);
      const colSpan = Number(cell.getAttributeNS(TABLE, 'number-columns-spanned') || count);
      if (rowSpan > 1 || colSpan > count) {
        if (rowRepeat !== 1 || rowSpan > 10000 || colSpan > MAX_COLUMNS) throw new Error('Aba contém células mescladas repetidas não suportadas para importação.');
        merged.push({ row: rowNumber, column, rows: rowSpan, columns: colSpan, value });
      }
      column += count;
    }
    for (let offset = 0; offset < rowRepeat; offset++) rows[rowNumber + offset] = [...values];
    rowNumber += rowRepeat;
  }
  for (const range of merged) {
    for (let row = range.row; row < range.row + range.rows; row++) {
      for (let column = range.column; column < range.column + range.columns; column++) {
        if (rows[row]) rows[row][column] ||= range.value;
      }
    }
  }
  return rows;
}

async function xlsxRows(buffer: ArrayBuffer, type: SheetType): Promise<string[][]> {
  await updateExistingXlsx(buffer, type, [], 'append');
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet(sheetNames[type]);
  if (!sheet) throw new Error(`A aba "${sheetNames[type]}" não foi encontrada.`);
  const { headers } = getSheetMapper(type);
  const header = headers.map((_, index) => text(sheet.getCell(2, index + 1).value));
  if (header.some((value, index) => headerName(value) !== headerName(headers[index]))) {
    throw new Error('Os cabeçalhos da aba não correspondem ao modelo esperado.');
  }
  const result: string[][] = [];
  const rowCount = Math.min(sheet.rowCount, MAX_ROWS);
  for (let rowIndex = 1; rowIndex <= rowCount; rowIndex++) {
    const row = sheet.getRow(rowIndex);
    result[rowIndex - 1] = Array.from({ length: Math.min(sheet.columnCount, MAX_COLUMNS) }, (_, index) => {
      const cell = row.getCell(index + 1);
      if (cell.type === ExcelJS.ValueType.Formula || cell.type === ExcelJS.ValueType.SharedString) return '';
      return index === columns[type].link ? href(cell.value) : text(cell.value);
    });
  }
  return result;
}

export async function importExistingSpreadsheet(
  buffer: ArrayBuffer,
  type: SheetType,
  extension: 'xlsx' | 'ods',
): Promise<ImportedSpreadsheetItems> {
  if (buffer.byteLength > 20 * 1024 * 1024) throw new Error('Escolha uma planilha de até 20 MB.');
  const rows = extension === 'xlsx' ? await xlsxRows(buffer, type) : await odsRows(buffer, type);
  const { headers } = getSheetMapper(type);
  const expectedHeaders = headers.map(headerName);
  const headerIndex = rows.slice(0, 100).findIndex(row =>
    expectedHeaders.every((header, index) => headerName(row[index] || '') === header));
  if (headerIndex < 0) {
    throw new Error('Os cabeçalhos da aba não correspondem ao modelo esperado.');
  }
  const items: ARPItem[] = [];
  const skippedRows: number[] = [];
  for (let index = headerIndex + 1; index < rows.length; index++) {
    const item = importedItem(rows[index] || [], type);
    if (item) items.push(item);
    else if ((rows[index] || []).some(value => value.trim())) skippedRows.push(index + 1);
  }
  return { items, skippedRows };
}
