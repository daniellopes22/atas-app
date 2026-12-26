/**
 * @module lib/existingXlsx
 * Atualização de planilha XLSX existente preservando o arquivo original.
 */
import JSZip from 'jszip';
import type { ARPItem, SheetType } from '@/types';
import { getSheetMapper, rowsToSheetValues } from './sheetMapping';
import { balanceHeaders, balanceValues } from './sheetBalance';
import { planExistingSheetUpdates, type ExistingSheetIdentity, type ExistingSheetIssue, type ExistingSheetResult } from './existingSheetIdentity';

const mainNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
const maxXmlBytes = 20 * 1024 * 1024;
const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const sheetNames: Record<SheetType, string> = {
  consumo: 'Atas - Mat. Consumo',
  permanente: 'Atas - Mat. Permanente',
  contratos: 'Atas - Contratos',
};
const columns: Record<SheetType, { material: number; ata: number; item: number; uasg: number; contato: number; validity: number; formula: number[]; replace: number[] }> = {
  consumo: { material: 1, ata: 11, item: 12, uasg: 9, contato: 18, validity: 13, formula: [4, 7, 8, 15, 17], replace: [1, 2, 3, 6, 9, 10, 11, 12, 13, 14, 16, 18, 19, 20, 21, 22, 23] },
  permanente: { material: 2, ata: 10, item: 11, uasg: 8, contato: 14, validity: 12, formula: [5, 7], replace: [1, 2, 3, 4, 6, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18] },
  contratos: { material: 1, ata: 8, item: 9, uasg: 6, contato: 16, validity: 10, formula: [3, 5, 12, 14], replace: [1, 2, 4, 6, 7, 8, 9, 10, 11, 13, 16, 17, 18, 19] },
};

type ZipStreamObject = JSZip.JSZipObject & {
  internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
  _data: { crc32?: number };
};

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

async function readBytes(file: JSZip.JSZipObject, limit: number, checkCrc: boolean): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  let crc = -1;
  const stream = (file as ZipStreamObject).internalStream('uint8array');
  await new Promise<void>((resolve, reject) => {
    stream.on('data', chunk => {
      length += chunk.length;
      if (length > limit) {
        stream.pause();
        reject(new Error('A planilha é grande demais para ser atualizada com segurança.'));
      } else {
        if (checkCrc) {
          for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
        }
        chunks.push(chunk);
      }
    }).on('error', () => reject(new Error('A planilha está danificada e não pode ser atualizada com segurança.'))).on('end', resolve).resume();
  });
  if (checkCrc && (typeof (file as ZipStreamObject)._data.crc32 !== 'number' ||
    (crc ^ -1) !== (file as ZipStreamObject)._data.crc32)) {
    throw new Error('A planilha está danificada e não pode ser atualizada com segurança.');
  }
  const data = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}

async function readXml(zip: JSZip, path: string, required = true): Promise<Document | null> {
  const file = zip.file(path);
  if (!file) {
    if (!required) return null;
    throw new Error('A planilha não contém os dados necessários para a atualização.');
  }
  const data = await readBytes(file, maxXmlBytes, false);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new Error('Não foi possível ler o texto da planilha.');
  }
  if (/<!DOCTYPE/i.test(text)) throw new Error('A planilha contém recursos que não podem ser conferidos com segurança.');
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.getElementsByTagName('parsererror').length) throw new Error('Não foi possível ler a estrutura da planilha.');
  return xml;
}

function elements(parent: Document | Element, name: string): Element[] {
  return Array.from(parent.getElementsByTagNameNS(mainNs, name));
}

function colNumber(value: string): number {
  return [...value].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
}

function colName(value: number): string {
  let name = '';
  while (value > 0) {
    value--;
    name = String.fromCharCode(65 + value % 26) + name;
    value = Math.floor(value / 26);
  }
  return name;
}

function position(ref: string): { row: number; col: number } {
  const match = /^([A-Z]{1,3})([1-9]\d*)$/.exec(ref);
  if (!match) throw new Error('A planilha contém uma posição de célula não reconhecida.');
  const row = Number(match[2]);
  const col = colNumber(match[1]);
  if (row > 1048576 || col > 16384) throw new Error('A planilha contém uma posição de célula inválida.');
  return { row, col };
}

function cleanHeader(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/unitario/g, 'unit').replace(/pncp/g, '').replace(/[^a-z0-9]/g, '');
}

function digitsFromContact(value: string): string {
  const matches: string[] = value.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g) ?? [];
  const labelledCpf = /\b(?:CPF|CNPJ)\s*:?\s*(\d{11})\b/i.exec(value);
  if (labelledCpf) matches.push(labelledCpf[1]);
  const ids = [...new Set(matches.map(match => match.replace(/\D/g, '')))];
  return ids.length === 1 ? ids[0] : '';
}

function uasgFromText(value: string): string {
  return /^\s*(\d{1,6})\s*(?:-|$)/.exec(value)?.[1] ?? '';
}

interface MergedRange { firstRow: number; lastRow: number; firstCol: number; lastCol: number }

function rangesForSheet(sheet: Document): MergedRange[] {
  return elements(sheet, 'mergeCell').map(node => {
    const ref = node.getAttribute('ref') ?? '';
    const parts = ref.split(':');
    if (parts.length !== 2) throw new Error('A planilha contém células agrupadas em formato não reconhecido.');
    const first = position(parts[0]);
    const last = position(parts[1]);
    if (last.row < first.row || last.col < first.col) throw new Error('A planilha contém células agrupadas inválidas.');
    return { firstRow: first.row, lastRow: last.row, firstCol: first.col, lastCol: last.col };
  });
}

function cellValue(cell: Element | undefined, strings: string[]): string {
  if (!cell) return '';
  if (elements(cell, 'f').length) return '';
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') return elements(cell, 't').map(node => node.textContent ?? '').join('');
  const raw = elements(cell, 'v')[0]?.textContent ?? '';
  if (type === 's') {
    if (!/^\d+$/.test(raw) || Number(raw) >= strings.length) throw new Error('A planilha contém texto em formato não reconhecido.');
    return strings[Number(raw)];
  }
  return raw;
}

function text(value: string | number): string {
  const result = String(value);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(result)) {
    throw new Error('Um item contém caracteres que não podem ser gravados na planilha.');
  }
  return result;
}

function archiveEntryCount(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  const min = Math.max(0, buffer.byteLength - 65557);
  for (let offset = buffer.byteLength - 22; offset >= min; offset--) {
    if (view.getUint32(offset, true) !== 0x06054b50 ||
      offset + 22 + view.getUint16(offset + 20, true) !== buffer.byteLength) continue;
    const disk = view.getUint16(offset + 4, true);
    const directoryDisk = view.getUint16(offset + 6, true);
    const diskEntries = view.getUint16(offset + 8, true);
    const entries = view.getUint16(offset + 10, true);
    const size = view.getUint32(offset + 12, true);
    const start = view.getUint32(offset + 16, true);
    if (disk || directoryDisk || diskEntries !== entries || entries === 0xffff ||
      size === 0xffffffff || start === 0xffffffff || start + size > offset) break;
    return entries;
  }
  throw new Error('Não foi possível verificar a estrutura do arquivo da planilha.');
}

export async function updateExistingXlsx(
  buffer: ArrayBuffer,
  type: SheetType,
  items: ARPItem[],
  mode: 'append' | 'replace',
  reviewedUnidentifiedRows = false,
): Promise<ExistingSheetResult> {
  if (buffer.byteLength > 20 * 1024 * 1024) throw new Error('Escolha uma planilha de até 20 MB.');
  const entries = archiveEntryCount(buffer);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Não foi possível abrir o arquivo. Escolha uma planilha Excel válida e sem senha.');
  }
  const files = Object.values(zip.files);
  if (entries !== files.length || files.length > 2000 ||
    files.some(file => file.unsafeOriginalName && file.unsafeOriginalName !== file.name)) {
    throw new Error('A planilha contém uma estrutura que não pode ser atualizada com segurança.');
  }
  if (files.some(file => /(^|\/)(_xmlsignatures|vbaProject\.bin)(\/|$)/i.test(file.name))) {
    throw new Error('Planilhas assinadas ou com macros não podem ser atualizadas por esta função.');
  }
  let expanded = 0;
  for (const file of files) {
    if (file.dir) continue;
    const data = await readBytes(file, Math.min(maxXmlBytes, 80 * 1024 * 1024 - expanded), true);
    expanded += data.length;
    zip.file(file.name, data, {
      date: file.date, comment: file.comment, unixPermissions: file.unixPermissions,
      dosPermissions: file.dosPermissions, compression: 'DEFLATE', createFolders: false,
    });
  }
  const workbook = await readXml(zip, 'xl/workbook.xml');
  const rels = await readXml(zip, 'xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw new Error('Não foi possível abrir a planilha.');
  const sheetEntry = elements(workbook, 'sheet').find(node => node.getAttribute('name') === sheetNames[type]);
  if (!sheetEntry) throw new Error(`A aba "${sheetNames[type]}" não foi encontrada.`);
  const relationId = sheetEntry.getAttributeNS(relNs, 'id');
  const relation = Array.from(rels.getElementsByTagNameNS(packageRelNs, 'Relationship'))
    .find(node => node.getAttribute('Id') === relationId);
  const target = relation?.getAttribute('Target') ?? '';
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(sheetPath) || relation?.getAttribute('TargetMode') === 'External') {
    throw new Error('Não foi possível identificar a aba de destino com segurança.');
  }
  const sheet = await readXml(zip, sheetPath);
  const shared = await readXml(zip, 'xl/sharedStrings.xml', false);
  const styles = await readXml(zip, 'xl/styles.xml', false);
  if (!sheet) throw new Error('Não foi possível abrir a aba de destino.');
  if (elements(sheet, 'sheetProtection').length) throw new Error('A aba está protegida e não pode ser alterada pelo aplicativo.');
  const strings = shared ? elements(shared, 'si').map(node => elements(node, 't').map(t => t.textContent ?? '').join('')) : [];
  const data = elements(sheet, 'sheetData')[0];
  if (!data) throw new Error('Não foi possível identificar as linhas da aba.');
  const rowNodes = new Map<number, Element>();
  const cells = new Map<string, Element>();
  let lastDataRow = 2;
  let lastColumn = 0;
  for (const row of elements(data, 'row')) {
    const rowIndex = Number(row.getAttribute('r'));
    if (!Number.isInteger(rowIndex) || rowIndex < 1 || rowNodes.has(rowIndex)) throw new Error('A planilha contém linhas em formato não reconhecido.');
    rowNodes.set(rowIndex, row);
    for (const cell of elements(row, 'c')) {
      const ref = cell.getAttribute('r') ?? '';
      const pos = position(ref);
      if (pos.row !== rowIndex || cells.has(ref)) throw new Error('A planilha contém células em formato não reconhecido.');
      cells.set(ref, cell);
      lastColumn = Math.max(lastColumn, pos.col);
      if (elements(cell, 'v').length || elements(cell, 'f').length || elements(cell, 'is').length) {
        lastDataRow = Math.max(lastDataRow, rowIndex);
      }
    }
  }
  const merged = rangesForSheet(sheet);
  for (const range of merged) {
    lastColumn = Math.max(lastColumn, range.lastCol);
    lastDataRow = Math.max(lastDataRow, range.lastRow);
  }
  const hyperlinkRows: Array<{ first: number; last: number }> = [];
  for (const hyperlink of elements(sheet, 'hyperlink')) {
    const ref = hyperlink.getAttribute('ref') ?? '';
    const parts = ref.split(':');
    const first = position(parts[0]).row;
    const last = position(parts[parts.length - 1]).row;
    hyperlinkRows.push({ first, last });
    lastDataRow = Math.max(lastDataRow, last);
  }
  const read = (row: number, col: number): string => {
    const range = merged.find(r => row >= r.firstRow && row <= r.lastRow && col >= r.firstCol && col <= r.lastCol);
    const ref = range ? `${colName(range.firstCol)}${range.firstRow}` : `${colName(col)}${row}`;
    return cellValue(cells.get(ref), strings);
  };
  const { headers, map } = getSheetMapper(type);
  for (let index = 0; index < headers.length; index++) {
    const actual = cleanHeader(read(2, index + 1));
    const expected = cleanHeader(headers[index]);
    if (actual !== expected) {
      throw new Error(`O cabeçalho da coluna ${colName(index + 1)} não corresponde ao modelo esperado. Nenhuma alteração foi feita.`);
    }
  }
  const config = columns[type];
  const customDateFormats = new Set((styles ? elements(styles, 'numFmt') : []).filter(node => {
    const format = (node.getAttribute('formatCode') ?? '').toLowerCase()
      .replace(/"[^"]*"|\[[^\]]*\]|\\.|_.|\*./g, '');
    return /[dy]/.test(format) && /[mdy]/.test(format);
  }).map(node => Number(node.getAttribute('numFmtId'))));
  const dateStyles = new Set<string>();
  const cellXfs = styles ? elements(styles, 'cellXfs')[0] : undefined;
  if (cellXfs) {
    Array.from(cellXfs.children).forEach((node, index) => {
      if (node.namespaceURI !== mainNs || node.localName !== 'xf') return;
      const format = Number(node.getAttribute('numFmtId'));
      if ((format >= 14 && format <= 17) || format === 22 ||
        (format >= 27 && format <= 31) || (format >= 34 && format <= 36) ||
        (format >= 50 && format <= 58) || customDateFormats.has(format)) {
        dateStyles.add(String(index));
      }
    });
  }
  const fallbackDateStyle = [...cells.entries()].find(([ref, cell]) =>
    position(ref).row >= 3 && position(ref).col === config.validity &&
    dateStyles.has(cell.getAttribute('s') ?? ''))?.[1].getAttribute('s');
  const uses1904Dates = ['1', 'true'].includes(elements(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const existing: ExistingSheetIdentity[] = [];
  for (const row of [...rowNodes.keys()].filter(n => n >= 3).sort((a, b) => a - b)) {
    const material = read(row, config.material);
    if (material.trim().toUpperCase() === 'TOTAL GERAL') continue;
    let ata = read(row, config.ata);
    let item = read(row, config.item);
    if (!material && !ata && !item &&
      !Array.from({ length: headers.length }, (_, index) => read(row, index + 1)).some(Boolean)) continue;
    const identityRef = (col: number) => {
      const range = merged.find(r => row >= r.firstRow && row <= r.lastRow && col >= r.firstCol && col <= r.lastCol);
      return range ? `${colName(range.firstCol)}${range.firstRow}` : `${colName(col)}${row}`;
    };
    const ataRef = identityRef(config.ata);
    const itemRef = identityRef(config.item);
    const identityCells = [cells.get(ataRef), cells.get(itemRef)];
    const unresolved = ataRef === itemRef || identityCells.some(cell =>
      !!cell && (elements(cell, 'f').length > 0 || cell.getAttribute('t') === 'e'));
    if (ataRef === itemRef) { ata = ''; item = ''; }
    existing.push({ row, ata, item, unresolved, uasg: uasgFromText(read(row, config.uasg)), fornecedor: digitsFromContact(read(row, config.contato)) });
  }
  const identities = items.map(item => ({
    ata: item.numeroAta, item: item.numeroItem, uasg: item.uasg, fornecedor: item.niFornecedor,
  }));
  const plan = planExistingSheetUpdates(existing, identities, mode, reviewedUnidentifiedRows);
  const updateRows = plan.filter(action => action.kind === 'append' || action.kind === 'replace');
  const issues: ExistingSheetIssue[] = plan.flatMap(action =>
    action.kind === 'duplicate' || action.kind === 'ambiguous' || action.kind === 'incomplete'
      ? [{ index: action.index, reason: action.kind }] : []);
  const unchanged = () => ({ blob: new Blob([buffer], { type: mimeType }), appended: 0, replaced: 0, skipped: issues.length, issues });
  if (!updateRows.length) return unchanged();
  const balanceColumns = balanceHeaders.map(header => {
    const matches = Array.from({ length: lastColumn }, (_, i) => i + 1)
      .filter(col => cleanHeader(read(2, col)) === cleanHeader(header));
    if (matches.length > 1) throw new Error('Há cabeçalhos de saldo duplicados na planilha.');
    if (matches.length) return matches[0];
    if (++lastColumn > 16384) throw new Error('A planilha não possui espaço para acrescentar as colunas de saldo.');
    return lastColumn;
  });

  function write(rowIndex: number, col: number, value: string | number, formula: boolean): void {
    const ref = `${colName(col)}${rowIndex}`;
    let row = rowNodes.get(rowIndex);
    if (!row) {
      row = sheet!.createElementNS(mainNs, 'row');
      row.setAttribute('r', String(rowIndex));
      const after = [...rowNodes].find(([number]) => number > rowIndex)?.[1];
      data.insertBefore(row, after ?? null);
      rowNodes.set(rowIndex, row);
    }
    let cell = cells.get(ref);
    if (!cell) {
      cell = sheet!.createElementNS(mainNs, 'c');
      cell.setAttribute('r', ref);
      const after = Array.from(row.children).find(child =>
        child.localName === 'c' && position(child.getAttribute('r') ?? '').col > col);
      row.insertBefore(cell, after ?? null);
      cells.set(ref, cell);
    }
    if (!cell.hasAttribute('s')) {
      for (let templateRow = rowIndex - 1; templateRow >= Math.max(3, rowIndex - 20); templateRow--) {
        const templateStyle = cells.get(`${colName(col)}${templateRow}`)?.getAttribute('s');
        if (templateStyle) {
          cell.setAttribute('s', templateStyle);
          break;
        }
      }
    }
    while (cell.firstChild) cell.removeChild(cell.firstChild);
    cell.removeAttribute('t');
    const content = text(value);
    if (formula && content.startsWith('=')) {
      const f = sheet!.createElementNS(mainNs, 'f');
      f.textContent = content.slice(1);
      cell.appendChild(f);
    } else if (col === config.validity && rowIndex >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(content) &&
      Number.isFinite(Date.parse(`${content}T00:00:00Z`)) &&
      new Date(`${content}T00:00:00Z`).toISOString().slice(0, 10) === content &&
      content >= (uses1904Dates ? '1904-01-01' : '1900-03-01') &&
      (dateStyles.has(cell.getAttribute('s') ?? '') || fallbackDateStyle)) {
      const style = dateStyles.has(cell.getAttribute('s') ?? '') ? cell.getAttribute('s') : fallbackDateStyle;
      if (style) cell.setAttribute('s', style);
      const epoch = Date.parse(uses1904Dates ? '1904-01-01T00:00:00Z' : '1899-12-30T00:00:00Z');
      const v = sheet!.createElementNS(mainNs, 'v');
      v.textContent = String((Date.parse(`${content}T00:00:00Z`) - epoch) / 86400000);
      cell.appendChild(v);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      const v = sheet!.createElementNS(mainNs, 'v');
      v.textContent = content;
      cell.appendChild(v);
    } else {
      cell.setAttribute('t', 'inlineStr');
      const inline = sheet!.createElementNS(mainNs, 'is');
      const t = sheet!.createElementNS(mainNs, 't');
      t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
      t.textContent = content;
      inline.appendChild(t);
      cell.appendChild(inline);
    }
  }
  balanceHeaders.forEach((header, index) => {
    if (!read(2, balanceColumns[index])) write(2, balanceColumns[index], header, false);
  });

  let appended = 0;
  let replaced = 0;
  for (const action of updateRows) {
    const row = action.kind === 'replace' ? action.row : ++lastDataRow;
    if (row > 1048576) throw new Error('A planilha não possui linhas disponíveis.');
    if (merged.some(range => row >= range.firstRow && row <= range.lastRow) ||
      (action.kind === 'replace' && hyperlinkRows.some(range => row >= range.first && row <= range.last))) {
      issues.push({ index: action.index, reason: 'protected' });
      continue;
    }
    const values = rowsToSheetValues([map(items[action.index], row)], headers)[0];
    const mapped: ExistingSheetIdentity = {
      row,
      ata: String(values[config.ata - 1] ?? ''),
      item: String(values[config.item - 1] ?? ''),
      uasg: uasgFromText(String(values[config.uasg - 1] ?? '')),
      fornecedor: digitsFromContact(String(values[config.contato - 1] ?? '')),
    };
    if (planExistingSheetUpdates([mapped], [identities[action.index]], 'replace')[0].kind !== 'replace') {
      issues.push({ index: action.index, reason: 'ambiguous' });
      continue;
    }
    const toWrite = action.kind === 'append' ? values.map((_, i) => i + 1) : config.replace;
    if ([...toWrite, ...balanceColumns].some(col => {
      const current = cells.get(`${colName(col)}${row}`);
      return current && (current.hasAttribute('cm') || current.hasAttribute('vm') ||
        Array.from(current.children).some(child => !['f', 'v', 'is'].includes(child.localName)) ||
        (action.kind === 'replace' && elements(current, 'f').length > 0));
    })) {
      issues.push({ index: action.index, reason: 'protected' });
      continue;
    }
    for (const col of toWrite) {
      if (action.kind === 'replace' && values[col - 1] === '') continue;
      write(row, col, values[col - 1], config.formula.includes(col));
    }
    const balances = balanceValues(items[action.index]);
    balanceColumns.forEach((col, index) => {
      write(row, col, balances[index], false);
    });
    if (action.kind === 'append') appended++; else replaced++;
  }
  if (!appended && !replaced) return unchanged();
  let calc = elements(workbook, 'calcPr')[0];
  if (!calc) {
    calc = workbook.createElementNS(mainNs, 'calcPr');
    workbook.documentElement.appendChild(calc);
  }
  calc.setAttribute('fullCalcOnLoad', '1');
  calc.setAttribute('forceFullCalc', '1');
  const serializer = new XMLSerializer();
  zip.file(sheetPath, serializer.serializeToString(sheet));
  zip.file('xl/workbook.xml', serializer.serializeToString(workbook));
  const blob = await zip.generateAsync({ type: 'blob', mimeType });
  return { blob, appended, replaced, skipped: issues.length, issues };
}
