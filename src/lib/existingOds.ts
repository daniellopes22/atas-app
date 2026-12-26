/**
 * @module lib/existingOds
 * Atualização de planilha ODS existente preservando o arquivo original.
 */
import JSZip from 'jszip';
import type { ARPItem, SheetType } from '@/types';
import { planExistingSheetUpdates, type ExistingSheetIdentity } from './existingSheetIdentity';
import { getSheetMapper, rowsToSheetValues } from './sheetMapping';
import { balanceHeaders, balanceValues } from './sheetBalance';

const MIME = 'application/vnd.oasis.opendocument.spreadsheet';
const TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
const MAX_FILE = 25 * 1024 * 1024;
const MAX_UNCOMPRESSED = 100 * 1024 * 1024;
const MAX_CONTENT = 30 * 1024 * 1024;
const MAX_ROWS = 1048576;
const MAX_COLS = 16384;
const MAX_CELLS = 1000000;
const MAX_OCCUPIED_ROWS = 100000;
const REPLACE_COLUMNS: Record<SheetType, number[]> = {
  consumo: [0, 1, 2, 5, 8, 9, 10, 11, 12, 13, 15, 17, 18, 19, 20, 21, 22],
  permanente: [0, 1, 2, 3, 5, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17],
  contratos: [0, 1, 3, 5, 6, 7, 8, 9, 10, 12, 15, 16, 17, 18],
};

function fail(message: string): never {
  throw new Error(`Não foi possível atualizar a planilha: ${message}`);
}

// Inspect the central directory before JSZip decompresses any untrusted entry.
function checkZip(buffer: ArrayBuffer): Map<string, { size: number; crc: number }> {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 22 || buffer.byteLength > MAX_FILE) {
    fail('o arquivo está vazio ou excede o limite de 25 MB.');
  }
  const view = new DataView(buffer);
  const u16 = (p: number) => view.getUint16(p, true);
  const u32 = (p: number) => view.getUint32(p, true);
  let end = -1;
  for (let p = buffer.byteLength - 22; p >= Math.max(0, buffer.byteLength - 65557); p--) {
    if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === buffer.byteLength) { end = p; break; }
  }
  if (end < 0 || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) {
    fail('o arquivo é inválido ou está dividido em vários volumes.');
  }
  const count = u16(end + 10);
  const size = u32(end + 12);
  const offset = u32(end + 16);
  if (!count || count === 0xffff || size === 0xffffffff || offset === 0xffffffff ||
      offset + size !== end || count > 10000) fail('a estrutura de arquivos da planilha não é suportada.');
  let position = offset;
  let total = 0;
  const names = new Set<string>();
  const entries = new Map<string, { size: number; crc: number }>();
  const ranges: Array<[number, number]> = [];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (let i = 0; i < count; i++) {
    if (position + 46 > end || u32(position) !== 0x02014b50) fail('a estrutura de arquivos da planilha está corrompida.');
    const flags = u16(position + 8);
    const method = u16(position + 10);
    const compressed = u32(position + 20);
    const expanded = u32(position + 24);
    const nameLength = u16(position + 28);
    const extraLength = u16(position + 30);
    const commentLength = u16(position + 32);
    const local = u32(position + 42);
    const next = position + 46 + nameLength + extraLength + commentLength;
    if (next > end || flags & 0x41 || (method !== 0 && method !== 8) ||
        compressed === 0xffffffff || expanded === 0xffffffff || local === 0xffffffff ||
        local + 30 > offset || u32(local) !== 0x04034b50) fail('há um componente da planilha não suportado ou corrompido.');
    let name: string;
    try { name = decoder.decode(new Uint8Array(buffer, position + 46, nameLength)); }
    catch { fail('há nomes de componentes da planilha em codificação não suportada.'); }
    if (!name || name.includes('\\') || name.startsWith('/') || name.split('/').some(part => part === '..' || part === '.') || names.has(name)) {
      fail('há nomes de componentes da planilha duplicados ou inseguros.');
    }
    names.add(name);
    const localNameLength = u16(local + 26);
    const localExtraLength = u16(local + 28);
    const dataStart = local + 30 + localNameLength + localExtraLength;
    if (dataStart + compressed > offset || u16(local + 6) !== flags || u16(local + 8) !== method ||
        localNameLength !== nameLength ||
        new Uint8Array(buffer, local + 30, localNameLength).some((b, n) => b !== view.getUint8(position + 46 + n)) ||
        (!(flags & 8) && (u32(local + 14) !== u32(position + 16) ||
          u32(local + 18) !== compressed || u32(local + 22) !== expanded))) {
      fail('um componente da planilha possui informações inconsistentes.');
    }
    ranges.push([local, dataStart + compressed]);
    entries.set(name, { size: expanded, crc: u32(position + 16) });
    if (/^META-INF\/.*signatures?\.xml$/i.test(name)) fail('o documento possui assinatura digital, que não pode ser preservada após a alteração.');
    if (name === 'content.xml' && expanded > MAX_CONTENT) fail('o conteúdo da planilha excede o limite de 30 MB.');
    total += expanded;
    if (total > MAX_UNCOMPRESSED || (expanded > 1024 * 1024 && expanded > compressed * 1000)) {
      fail('o conteúdo descompactado excede os limites de segurança.');
    }
    if (name === 'mimetype' && (local !== 0 || method !== 0 || u16(local + 28) !== 0)) {
      fail('a identificação do formato ODS não está na posição esperada.');
    }
    position = next;
  }
  if (position !== end || !names.has('mimetype') || !names.has('content.xml') || !names.has('META-INF/manifest.xml')) {
    fail('faltam componentes obrigatórios do arquivo ODS.');
  }
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges.some((range, i) => i > 0 && range[0] < ranges[i - 1][1])) fail('há componentes sobrepostos na estrutura do arquivo.');
  return entries;
}

async function validateEntries(zip: JSZip, entries: Map<string, { size: number; crc: number }>): Promise<void> {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let bit = 0; bit < 8; bit++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    table[n] = c;
  }
  for (const [name, expected] of entries) {
    const file = zip.files[name];
    if (!file) fail('um componente da planilha não pôde ser preservado.');
    if (file.dir) {
      if (expected.size !== 0 || expected.crc !== 0) fail('uma pasta do arquivo contém dados não suportados.');
      continue;
    }
    await new Promise<void>((resolve, reject) => {
      let size = 0;
      let crc = 0xffffffff;
      const stream = (file as JSZip.JSZipObject & {
        internalStream(type: 'uint8array'): {
          on(event: 'data', callback: (data: Uint8Array) => void): void;
          on(event: 'error' | 'end', callback: () => void): void;
          pause(): void;
          resume(): void;
        };
      }).internalStream('uint8array');
      stream.on('data', (data: Uint8Array) => {
        size += data.length;
        if (size > expected.size) {
          stream.pause();
          reject(new Error('O conteúdo descompactado excede o tamanho declarado.'));
          return;
        }
        for (const byte of data) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
      });
      stream.on('error', () => reject(new Error('Um componente da planilha está corrompido.')));
      stream.on('end', () => {
        if (size !== expected.size || (crc ^ 0xffffffff) >>> 0 !== expected.crc) {
          reject(new Error('Um componente da planilha está corrompido.'));
        } else resolve();
      });
      stream.resume();
    }).catch(() => fail('um componente da planilha está corrompido ou excede o tamanho declarado.'));
  }
}

function parseXml(xml: string, label: string): Document {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fail(`${label} contém declarações de estrutura não suportadas.`);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement.localName === 'parsererror') {
    fail(`${label} contém uma estrutura inválida.`);
  }
  return doc;
}

function children(element: Element, ns: string, local: string): Element[] {
  return Array.from(element.children).filter(child => child.namespaceURI === ns && child.localName === local);
}

function repeat(element: Element, name: string, max: number): number {
  const raw = element.getAttributeNS(TABLE, name);
  if (raw === null) return 1;
  if (!/^[1-9]\d*$/.test(raw)) fail('há uma repetição de linha ou coluna inválida.');
  const count = Number(raw);
  if (!Number.isSafeInteger(count) || count > max) fail('há uma repetição acima dos limites permitidos.');
  return count;
}

function cells(row: Element): Element[] {
  return Array.from(row.children).filter(cell => cell.namespaceURI === TABLE &&
    (cell.localName === 'table-cell' || cell.localName === 'covered-table-cell'));
}

function hasValue(cell: Element): boolean {
  if (cell.localName === 'covered-table-cell') return true;
  return Array.from(cell.attributes).some(a =>
    (a.namespaceURI === OFFICE && a.localName !== 'value-type') ||
    (a.namespaceURI === TABLE && !['style-name', 'number-columns-repeated'].includes(a.localName)) ||
    (a.namespaceURI !== OFFICE && a.namespaceURI !== TABLE && a.namespaceURI !== 'http://www.w3.org/2000/xmlns/')) ||
    Array.from(cell.children).some(child => child.namespaceURI !== TEXT || child.localName !== 'p' ||
      !!child.textContent?.trim() || child.children.length > 0) || !!cell.textContent?.trim();
}

function cellText(cell: Element | undefined): string {
  if (!cell || cell.localName !== 'table-cell' || cell.hasAttributeNS(TABLE, 'formula')) return '';
  const paragraphs = children(cell, TEXT, 'p');
  if (!paragraphs.length) return (cell.getAttributeNS(OFFICE, 'value') || cell.getAttributeNS(OFFICE, 'string-value') || '').trim();
  let length = 0;
  const read = (node: Node, depth: number): string | null => {
    if (depth > 32) fail('uma célula possui formatação excessivamente complexa.');
    if (node.nodeType === 3 || node.nodeType === 4) {
      const value = node.nodeValue || '';
      length += value.length;
      if (length > 4096) fail('uma célula de identificação excede o limite de texto.');
      return value;
    }
    if (node.nodeType !== 1) return null;
    const element = node as Element;
    if (element.namespaceURI !== TEXT) return null;
    if (element.localName === 'line-break' || element.localName === 'tab') return ' ';
    if (element.localName === 's') {
      const raw = element.getAttributeNS(TEXT, 'c') || '1';
      if (!/^[1-9]\d*$/.test(raw) || Number(raw) > 4096) fail('uma célula possui espaços repetidos em excesso.');
      length += Number(raw);
      if (length > 4096) fail('uma célula de identificação excede o limite de texto.');
      return ' '.repeat(Number(raw));
    }
    if (!['p', 'span', 'a'].includes(element.localName)) return null;
    const parts = Array.from(element.childNodes).map(child => read(child, depth + 1));
    return parts.some(part => part === null) ? null : parts.join('');
  };
  const values = paragraphs.map(p => read(p, 0));
  return values.some(value => value === null) ? '' : values.join(' ').trim();
}

function normalizeHeader(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\bunitario\b/g, 'unit').replace(/\bpncp\b[\s\W]*$/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function replaceable(cell: Element): boolean {
  const officeValues = ['value-type', 'value', 'string-value', 'date-value', 'time-value', 'boolean-value', 'currency'];
  return cell.localName === 'table-cell' &&
    Array.from(cell.attributes).every(a =>
      (a.namespaceURI === TABLE && ['style-name', 'number-columns-repeated'].includes(a.localName)) ||
      (a.namespaceURI === OFFICE && officeValues.includes(a.localName)) ||
      a.namespaceURI === 'http://www.w3.org/2000/xmlns/') &&
    Array.from(cell.children).length <= 1 &&
    Array.from(cell.children).every(child => child.namespaceURI === TEXT && child.localName === 'p' &&
      child.children.length === 0 && Array.from(child.attributes).every(a =>
        (a.namespaceURI === TEXT && a.localName === 'style-name') ||
        (a.namespaceURI === 'http://www.w3.org/XML/1998/namespace' && a.localName === 'space')));
}

type RowInfo = { element: Element; start: number; count: number; byColumn: Map<number, Element>; occupied: boolean; merged: boolean };
type Merge = { firstRow: number; lastRow: number; firstCol: number; lastCol: number; anchor: Element };

function inspectRows(sheet: Element): RowInfo[] {
  const result: RowInfo[] = [];
  let rowNumber = 1;
  let budget = 0;
  for (const child of Array.from(sheet.children)) {
    if (child.namespaceURI !== TABLE) continue;
    if (['table-row-group', 'table-header-rows', 'table-rows'].includes(child.localName)) {
      fail('a aba utiliza grupos de linhas que não podem ser alterados com segurança.');
    }
    if (child.localName !== 'table-row') continue;
    const count = repeat(child, 'number-rows-repeated', MAX_ROWS);
    if (rowNumber + count - 1 > MAX_ROWS) fail('a aba excede o limite de 1.048.576 linhas.');
    const byColumn = new Map<number, Element>();
    let column = 0;
    let occupied = false;
    let merged = false;
    for (const cell of cells(child)) {
      const n = repeat(cell, 'number-columns-repeated', MAX_COLS);
      if (column + n > MAX_COLS) fail('a aba excede o limite de 16.384 colunas.');
      budget += n;
      if (budget > MAX_CELLS) fail('a estrutura de células excede o limite de segurança.');
      const value = hasValue(cell);
      if (value) occupied = true;
      if (cell.localName === 'covered-table-cell' || cell.hasAttributeNS(TABLE, 'number-columns-spanned') ||
          cell.hasAttributeNS(TABLE, 'number-rows-spanned') || cell.hasAttributeNS(TABLE, 'number-matrix-columns-spanned') ||
          cell.hasAttributeNS(TABLE, 'number-matrix-rows-spanned')) merged = true;
      for (let c = column; c < column + n; c++) byColumn.set(c, cell);
      column += n;
    }
    result.push({ element: child, start: rowNumber, count, byColumn, occupied, merged });
    rowNumber += count;
  }
  return result;
}

function mergedRanges(rows: RowInfo[]): Merge[] {
  const ranges: Merge[] = [];
  for (const row of rows) {
    let col = 0;
    for (const cell of cells(row.element)) {
      const count = repeat(cell, 'number-columns-repeated', MAX_COLS);
      if (cell.hasAttributeNS(TABLE, 'number-matrix-columns-spanned') ||
          cell.hasAttributeNS(TABLE, 'number-matrix-rows-spanned')) {
        fail('a aba contém uma matriz de fórmulas que não pode ser preservada com segurança.');
      }
      const hasSpan = cell.hasAttributeNS(TABLE, 'number-columns-spanned') || cell.hasAttributeNS(TABLE, 'number-rows-spanned');
      if (hasSpan) {
        if (cell.localName !== 'table-cell') fail('uma mesclagem possui âncora inválida.');
        const width = repeat(cell, 'number-columns-spanned', MAX_COLS);
        const height = repeat(cell, 'number-rows-spanned', MAX_ROWS);
        if (col + width > MAX_COLS || row.start + row.count - 1 + height - 1 > MAX_ROWS) {
          fail('uma mesclagem ultrapassa os limites da planilha.');
        }
        if (count > 1 || (height > 1 && row.count > 1) || ranges.length + row.count > 10000) {
          fail('uma mesclagem repetida não pode ser verificada com segurança.');
        }
        for (let n = 0; n < row.count; n++) {
          ranges.push({ firstRow: row.start + n, lastRow: row.start + n + height - 1,
            firstCol: col, lastCol: col + width - 1, anchor: cell });
        }
      }
      col += count;
    }
  }
  if (ranges.length * (ranges.length + rows.length) > 20000000) {
    fail('a quantidade de mesclagens excede o limite de processamento seguro.');
  }
  for (let i = 0; i < ranges.length; i++) {
    const a = ranges[i];
    for (let j = 0; j < i; j++) {
      const b = ranges[j];
      if (a.firstRow <= b.lastRow && b.firstRow <= a.lastRow && a.firstCol <= b.lastCol && b.firstCol <= a.lastCol) {
        fail('a planilha contém mesclagens sobrepostas.');
      }
    }
  }
  return ranges;
}

function identityValues(row: RowInfo, rowNumber: number, columns: number[], ranges: Merge[]): { values: string[]; unresolved: boolean } {
  const sources = columns.map(col => {
    const range = ranges.find(r => rowNumber >= r.firstRow && rowNumber <= r.lastRow && col >= r.firstCol && col <= r.lastCol);
    const cell = row.byColumn.get(col);
    if (!range) {
      if (cell?.localName === 'covered-table-cell') fail('uma célula de identificação está coberta sem uma âncora identificável.');
      return { range, cell };
    }
    if (rowNumber !== range.firstRow || col !== range.firstCol) {
      if (cell && cell.localName !== 'covered-table-cell') {
        fail('uma mesclagem contém células de dados sobrepostas.');
      }
    }
    return { range, cell: range.anchor };
  });
  let unresolved = false;
  const values = sources.map((source, index) => {
    const shared = source.range && sources.some((other, otherIndex) => otherIndex !== index && other.range === source.range);
    const text = cellText(source.cell);
    const cell = source.cell;
    const unknown = !!cell && (cell.hasAttributeNS(TABLE, 'formula') ||
      Array.from(cell.attributes).some(a => a.namespaceURI === OFFICE && a.localName !== 'value-type' && !!a.value) ||
      !!cell.textContent?.trim() ||
      Array.from(cell.getElementsByTagNameNS('*', '*')).some(child => child.namespaceURI !== TEXT ||
        !['p', 'span', 's', 'line-break', 'tab', 'a'].includes(child.localName)));
    if (index < 2 && ((shared && (!!text || unknown)) || (!text && unknown))) unresolved = true;
    const value = shared ? '' : text;
    return value;
  });
  return { values, unresolved };
}

function supplierFromContact(value: string): string {
  const formatted = value.match(/\b(?:\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2}|\d{14})\b/g) || [];
  const labelled = Array.from(value.matchAll(/\b(?:CPF\s*\/\s*CNPJ|CPF|CNPJ)\s*:?\s*(\d{11})(?!\d)/gi), match => match[1]);
  const identifiers = new Set([...formatted, ...labelled].map(id => id.replace(/\D/g, '')));
  return identifiers.size === 1 ? [...identifiers][0] : '';
}

function supplierFromItem(value: string): string {
  const trimmed = value.trim();
  return /^(?:\d{11}|\d{14}|\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/.test(trimmed)
    ? trimmed.replace(/\D/g, '') : '';
}

function uasg(value: string): string {
  const match = value.trim().match(/^'?(\d{1,6})(?:\s*[-–]\s*.+)?$/);
  return match ? match[1] : '';
}

function splitRepeated(element: Element, attribute: string, index: number, count: number): Element {
  if (count === 1) return element;
  const parent = element.parentNode;
  if (!parent) fail('a estrutura da planilha está incompleta.');
  // Cloning IDs or other metadata would change the meaning of repeated elements.
  const allowed = attribute === 'number-rows-repeated'
    ? ['number-rows-repeated', 'style-name', 'default-cell-style-name']
    : ['number-columns-repeated', 'style-name'];
  if ((attribute === 'number-columns-repeated' ? !replaceable(element) :
    Array.from(element.attributes).some(a => a.namespaceURI !== TABLE || !allowed.includes(a.localName))) ||
      (attribute === 'number-rows-repeated' && cells(element).some(cell => hasValue(cell) ||
        Array.from(cell.attributes).some(a => a.namespaceURI !== TABLE || !['style-name', 'number-columns-repeated'].includes(a.localName))))) {
    fail('uma repetição contém metadados que não podem ser preservados com segurança.');
  }
  const make = (n: number) => {
    const clone = element.cloneNode(true) as Element;
    if (n === 1) clone.removeAttributeNS(TABLE, attribute);
    else clone.setAttributeNS(TABLE, `table:${attribute}`, String(n));
    return clone;
  };
  if (index > 0) parent.insertBefore(make(index), element);
  const selected = make(1);
  parent.insertBefore(selected, element);
  if (index + 1 < count) parent.insertBefore(make(count - index - 1), element);
  parent.removeChild(element);
  return selected;
}

function rowAt(sheet: Element, number: number): Element {
  const rows = inspectRows(sheet);
  const found = rows.find(row => number >= row.start && number < row.start + row.count);
  if (found) return splitRepeated(found.element, 'number-rows-repeated', number - found.start, found.count);
  const next = rows.length ? rows[rows.length - 1].start + rows[rows.length - 1].count : 1;
  if (number !== next || number > MAX_ROWS) fail('não há espaço seguro para acrescentar uma linha.');
  const row = sheet.ownerDocument.createElementNS(TABLE, 'table:table-row');
  const last = rows.length ? rows[rows.length - 1].element : null;
  if (last) sheet.insertBefore(row, last.nextSibling);
  else sheet.appendChild(row);
  return row;
}

function writableCell(row: Element, column: number, replace = false): Element | null {
  if (Array.from(row.children).some(child => child.namespaceURI !== TABLE ||
      !['table-cell', 'covered-table-cell'].includes(child.localName))) {
    fail('uma linha contém recursos que não podem ser alterados com segurança.');
  }
  let pos = 0;
  for (const cell of cells(row)) {
    const count = repeat(cell, 'number-columns-repeated', MAX_COLS);
    if (column < pos + count) {
      if (replace ? !replaceable(cell) : hasValue(cell)) return null;
      return splitRepeated(cell, 'number-columns-repeated', column - pos, count);
    }
    pos += count;
  }
  if (column >= MAX_COLS) fail('não há espaço para as colunas de saldo.');
  if (column > pos) {
    const gap = row.ownerDocument.createElementNS(TABLE, 'table:table-cell');
    if (column - pos > 1) gap.setAttributeNS(TABLE, 'table:number-columns-repeated', String(column - pos));
    row.appendChild(gap);
  }
  const cell = row.ownerDocument.createElementNS(TABLE, 'table:table-cell');
  row.appendChild(cell);
  return cell;
}

function write(cell: Element, value: string | number, formula: boolean): void {
  const doc = cell.ownerDocument;
  const paragraph = children(cell, TEXT, 'p')[0];
  while (cell.firstChild) cell.removeChild(cell.firstChild);
  for (const attr of Array.from(cell.attributes)) {
    if (attr.namespaceURI === OFFICE) cell.removeAttributeNode(attr);
  }
  if (formula && typeof value === 'string') {
    const expression = value.slice(1).replace(/\b(\$?[A-Z]{1,3}\$?\d+)\b/g, '[.$1]').replace(/,/g, ';');
    cell.setAttributeNS(TABLE, 'table:formula', `of:=${expression}`);
    cell.setAttributeNS(OFFICE, 'office:value-type', 'float');
    cell.removeAttributeNS(OFFICE, 'office:value');
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    cell.setAttributeNS(OFFICE, 'office:value-type', 'float');
    cell.setAttributeNS(OFFICE, 'office:value', String(value));
    if (paragraph) {
      paragraph.textContent = String(value);
      cell.appendChild(paragraph);
    }
  } else {
    cell.setAttributeNS(OFFICE, 'office:value-type', 'string');
    const p = paragraph || doc.createElementNS(TEXT, 'text:p');
    p.textContent = String(value);
    cell.appendChild(p);
  }
}

export async function updateExistingOds(
  buffer: ArrayBuffer, type: SheetType, items: ARPItem[], mode: 'append' | 'replace',
  reviewedUnidentifiedRows = false,
): Promise<{
  blob: Blob; appended: number; replaced: number; skipped: number;
  issues: Array<{ index: number; reason: 'duplicate' | 'ambiguous' | 'incomplete' | 'protected' }>;
}> {
  if (!['consumo', 'permanente', 'contratos'].includes(type) || !['append', 'replace'].includes(mode) ||
      !Array.isArray(items) || typeof reviewedUnidentifiedRows !== 'boolean') {
    fail('o tipo de aba, a operação ou a lista de itens é inválida.');
  }
  if (items.some(item => !item || typeof item !== 'object')) fail('a lista contém um item inválido.');
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') fail('o navegador não oferece suporte à leitura da estrutura da planilha.');
  const entries = checkZip(buffer);
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(buffer); }
  catch { fail('o arquivo está corrompido ou não pode ser lido.'); }
  await validateEntries(zip, entries);
  if (await zip.file('mimetype')!.async('string') !== MIME) fail('o arquivo não é uma planilha ODS.');
  const manifest = parseXml(await zip.file('META-INF/manifest.xml')!.async('string'), 'O manifesto');
  if (manifest.getElementsByTagNameNS('*', 'encryption-data').length) fail('o arquivo contém conteúdo criptografado.');
  const doc = parseXml(await zip.file('content.xml')!.async('string'), 'O conteúdo da planilha');
  if (doc.documentElement.namespaceURI !== OFFICE || doc.documentElement.localName !== 'document-content') fail('o conteúdo não é um documento ODS válido.');
  const names: Record<SheetType, string> = { consumo: 'Atas - Mat. Consumo', permanente: 'Atas - Mat. Permanente', contratos: 'Atas - Contratos' };
  const spreadsheets = Array.from(doc.getElementsByTagNameNS(OFFICE, 'spreadsheet'));
  if (spreadsheets.length !== 1) fail('a estrutura de abas não é reconhecida.');
  const sheets = children(spreadsheets[0], TABLE, 'table').filter(t => t.getAttributeNS(TABLE, 'name') === names[type]);
  if (sheets.length !== 1) fail('a aba solicitada não foi encontrada ou está duplicada.');
  const sheet = sheets[0];
  if (['true', '1'].includes(sheet.getAttributeNS(TABLE, 'protected') || '')) {
    return {
      blob: new Blob([buffer], { type: MIME }), appended: 0, replaced: 0, skipped: items.length,
      issues: items.map((_, index) => ({ index, reason: 'protected' as const })),
    };
  }
  const { headers, map } = getSheetMapper(type);
  const initial = inspectRows(sheet);
  const ranges = mergedRanges(initial);
  const cellCount = initial.reduce((total, row) => total + row.byColumn.size, 0);
  if (items.length > 1000 || cellCount * (items.length + 2) > 20000000) {
    fail('a quantidade de itens e células excede o limite de processamento seguro.');
  }
  const candidates = initial.filter(row => row.start <= 100 && row.count === 1 &&
    headers.every((header, index) => normalizeHeader(cellText(row.byColumn.get(index))) === normalizeHeader(header)));
  if (candidates.length !== 1 || candidates[0].merged ||
      ranges.some(range => range.firstRow <= candidates[0].start && range.lastRow >= candidates[0].start)) {
    fail('os cabeçalhos da aba não correspondem ao modelo esperado ou estão mesclados.');
  }
  const header = candidates[0];
  const identityColumns = type === 'consumo' ? [10, 11, 8, 17] : type === 'permanente' ? [9, 10, 7, 13] : [7, 8, 5, 15];
  const existing: ExistingSheetIdentity[] = [];
  const unresolvedRows: ExistingSheetIdentity[] = [];
  let lastOccupied = header.start;
  let lastColumn = headers.length - 1;
  for (const range of ranges) {
    lastOccupied = Math.max(lastOccupied, range.lastRow);
    lastColumn = Math.max(lastColumn, range.lastCol);
  }
  for (const row of initial) {
    for (const [col, cell] of row.byColumn) if (hasValue(cell)) lastColumn = Math.max(lastColumn, col);
    if (row.start + row.count - 1 <= header.start || (!row.occupied &&
      !ranges.some(range => range.firstRow <= row.start + row.count - 1 && range.lastRow >= row.start))) continue;
    const numbers = new Set<number>();
    if (row.occupied) {
      lastOccupied = Math.max(lastOccupied, row.start + row.count - 1);
      if (existing.length + row.count > MAX_OCCUPIED_ROWS) fail('a quantidade de linhas preenchidas excede o limite de segurança.');
      for (let n = 0; n < row.count; n++) numbers.add(row.start + n);
    } else {
      for (const range of ranges) {
        const first = Math.max(row.start, range.firstRow);
        const last = Math.min(row.start + row.count - 1, range.lastRow);
        if (last - first + 1 + numbers.size + existing.length > MAX_OCCUPIED_ROWS) {
          fail('a quantidade de linhas mescladas excede o limite de segurança.');
        }
        for (let number = first; number <= last; number++) numbers.add(number);
      }
    }
    if ((existing.length + numbers.size) * (items.length + ranges.length) > 20000000) {
      fail('a quantidade de itens, linhas e mesclagens excede o limite de processamento seguro.');
    }
    const materialColumn = type === 'permanente' ? 1 : 0;
    if (cellText(row.byColumn.get(materialColumn)).trim().toUpperCase() === 'TOTAL GERAL') continue;
    for (const rowNumber of numbers) {
      const { values, unresolved } = identityValues(row, rowNumber, identityColumns, ranges);
      const identity = { ata: values[0], item: values[1], uasg: uasg(values[2]),
        fornecedor: supplierFromContact(values[3]), row: rowNumber };
      existing.push(identity);
      if (unresolved) unresolvedRows.push(identity);
    }
  }
  if (existing.length * (items.length + ranges.length) > 20000000) {
    fail('a quantidade de itens e linhas preenchidas excede o limite de processamento seguro.');
  }
  const balanceStarts: number[] = [];
  for (let col = headers.length; col <= lastColumn; col++) {
    if (balanceHeaders.every((name, offset) => cellText(header.byColumn.get(col + offset)) === name)) balanceStarts.push(col);
  }
  if (balanceStarts.length > 1) fail('há conjuntos duplicados de colunas de saldo.');
  const balanceStart = balanceStarts.length ? balanceStarts[0] : lastColumn + 1;
  if (balanceStart + balanceHeaders.length > MAX_COLS) fail('não há espaço para as colunas de saldo.');
  const selected = items.map(item => ({
    ata: String(item.numeroAta || ''), item: item.numeroItem && item.numeroItemAta > 0 ? String(item.numeroItemAta) : '',
    uasg: uasg(String(item.uasg || '')), fornecedor: supplierFromItem(String(item.niFornecedor || '')),
  }));
  const actions = planExistingSheetUpdates(existing, selected, mode, reviewedUnidentifiedRows);
  let appended = 0;
  let replaced = 0;
  const issues: Array<{ index: number; reason: 'duplicate' | 'ambiguous' | 'incomplete' | 'protected' }> = [];
  const skip = (index: number, reason: 'duplicate' | 'ambiguous' | 'incomplete' | 'protected') => {
    issues.push({ index, reason });
  };
  let addedHeaders = balanceStarts.length > 0;
  const formulaColumns = type === 'consumo' ? [3, 6, 7, 14, 16] : type === 'permanente' ? [4, 6] : [2, 4, 11, 13];
  for (const action of actions) {
    if (action.kind !== 'append' && action.kind !== 'replace') { skip(action.index, action.kind); continue; }
    if (unresolvedRows.length &&
        planExistingSheetUpdates(unresolvedRows, [selected[action.index]], mode)[0].kind !== 'append') {
      skip(action.index, 'ambiguous');
      continue;
    }
    const rowNumber = action.kind === 'append' ? lastOccupied + 1 : action.row;
    const original = initial.find(row => rowNumber >= row.start && rowNumber < row.start + row.count);
    if (original?.merged || ranges.some(range => rowNumber >= range.firstRow && rowNumber <= range.lastRow)) {
      skip(action.index, 'protected');
      continue;
    }
    if (action.kind === 'append' && original?.occupied) { skip(action.index, 'ambiguous'); continue; }
    let values: (string | number)[];
    try { values = rowsToSheetValues([map(items[action.index], rowNumber)], headers)[0]; }
    catch { skip(action.index, 'incomplete'); continue; }
    if (values.some(value => typeof value === 'number' && !Number.isFinite(value))) {
      skip(action.index, 'incomplete');
      continue;
    }
    const mappedIdentity = identityColumns.map(col => String(values[col] ?? ''));
    const check = planExistingSheetUpdates([{
      ata: mappedIdentity[0], item: mappedIdentity[1], uasg: uasg(mappedIdentity[2]),
      fornecedor: supplierFromContact(mappedIdentity[3]), row: rowNumber,
    }], [selected[action.index]], 'replace')[0];
    if (check.kind !== 'replace') { skip(action.index, 'ambiguous'); continue; }
    const targets = [...values, ...balanceValues(items[action.index])];
    if (targets.some(value => (typeof value === 'number' && !Number.isFinite(value)) ||
      (typeof value === 'string' && /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(value)))) {
      skip(action.index, 'incomplete');
      continue;
    }
    const columns = targets.flatMap((value, i) => {
      if (value === '' || value === null || value === undefined) return [];
      if (action.kind === 'replace' && i < headers.length && !REPLACE_COLUMNS[type].includes(i)) return [];
      return [{ column: i < headers.length ? i : balanceStart + i - headers.length, value, index: i }];
    });
    if (action.kind === 'replace' && columns.some(({ column }) => {
      const cell = original?.byColumn.get(column);
      return cell ? !replaceable(cell) : false;
    })) {
      skip(action.index, 'protected');
      continue;
    }
    const row = rowAt(sheet, rowNumber);
    let written = 0;
    for (const { column, value, index } of columns) {
      const cell = writableCell(row, column, action.kind === 'replace');
      if (!cell) continue;
      write(cell, value, index < headers.length && formulaColumns.includes(index) && typeof value === 'string' && value.startsWith('='));
      written++;
    }
    if (!written) { skip(action.index, 'protected'); continue; }
    if (!addedHeaders) {
      const headerRow = rowAt(sheet, header.start);
      for (let i = 0; i < balanceHeaders.length; i++) {
        const cell = writableCell(headerRow, balanceStart + i);
        if (!cell) fail('as novas colunas de saldo não estão livres.');
        write(cell, balanceHeaders[i], false);
      }
      addedHeaders = true;
    }
    if (action.kind === 'append') { appended++; lastOccupied = rowNumber; }
    else replaced++;
  }
  if (!appended && !replaced) return {
    blob: new Blob([buffer], { type: MIME }), appended, replaced, skipped: issues.length, issues,
  };
  const root = doc.documentElement;
  const formulaNamespace = 'urn:oasis:names:tc:opendocument:xmlns:of:1.2';
  const existingFormulaNamespace = root.lookupNamespaceURI('of');
  if (existingFormulaNamespace && existingFormulaNamespace !== formulaNamespace) {
    fail('o documento utiliza um espaço de nomes de fórmulas incompatível.');
  }
  if (!existingFormulaNamespace) root.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:of', formulaNamespace);
  zip.file('content.xml', new XMLSerializer().serializeToString(doc));
  const blob = await zip.generateAsync({ type: 'blob', mimeType: MIME });
  return { blob, appended, replaced, skipped: issues.length, issues };
}
