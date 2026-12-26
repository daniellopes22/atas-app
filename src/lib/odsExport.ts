/**
 * @module lib/odsExport
 * Exportação da seleção para LibreOffice (.ods).
 */
import JSZip from 'jszip';
import type { ARPItem, SheetType } from '@/types';
import { getSheetMapper, rowsToSheetValues } from './sheetMapping';
import { balanceHeaders, balanceValues } from './sheetBalance';

const mimeType = 'application/vnd.oasis.opendocument.spreadsheet';

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function cellXml(value: unknown, dateCell: boolean): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<table:table-cell office:value-type="float" office:value="${value}"/>`;
  }
  if (typeof value === 'string' && value.startsWith('=')) {
    const openFormula = value.replace(/^=/, '')
      .replace(/\b(\$?[A-Z]{1,3}\$?\d+)\b/g, '[.$1]')
      .replace(/,/g, ';');
    const formula = escapeXml(`of:${openFormula}`);
    return `<table:table-cell table:formula="${formula}" office:value-type="float"/>`;
  }
  if (dateCell && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) {
      const readable = `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
      return `<table:table-cell office:value-type="date" office:date-value="${value}T00:00:00"><text:p>${readable}</text:p></table:table-cell>`;
    }
  }
  return `<table:table-cell office:value-type="string"><text:p>${escapeXml(String(value ?? ''))}</text:p></table:table-cell>`;
}

export async function exportToOds(items: ARPItem[], type: SheetType): Promise<Blob> {
  const { map, headers } = getSheetMapper(type);
  const exportHeaders = [...headers, ...balanceHeaders];
  const mappedRows = items.map((item, index) => map(item, index + 3));
  const dataRows = rowsToSheetValues(mappedRows, headers).map((row, index) => [...row, ...balanceValues(items[index])]);
  const validityColumn = type === 'consumo' ? 12 : type === 'permanente' ? 11 : 9;
  const allRows = [
    [],
    exportHeaders,
    ...dataRows,
  ];
  const rowsXml = allRows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => cellXml(value, rowIndex >= 2 && columnIndex === validityColumn)).join('');
    return `<table:table-row>${cells}</table:table-row>`;
  }).join('');
  const sheetName = type === 'consumo' ? 'Atas - Mat. Consumo' : type === 'permanente' ? 'Atas - Mat. Permanente' : 'Atas - Contratos';
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" office:version="1.3">
  <office:automatic-styles/>
  <office:body><office:spreadsheet><table:table table:name="${escapeXml(sheetName)}"><table:table-column table:number-columns-repeated="${exportHeaders.length}"/>${rowsXml}</table:table></office:spreadsheet></office:body>
</office:document-content>`;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${mimeType}"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="settings.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" office:version="1.3">
  <office:styles/><office:automatic-styles/><office:master-styles/>
</office:document-styles>`;
  const meta = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.3"><office:meta/></office:document-meta>`;
  const settings = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.3"><office:settings/></office:document-settings>`;
  const zip = new JSZip();
  zip.file('mimetype', mimeType, { compression: 'STORE' });
  zip.file('content.xml', content);
  zip.file('styles.xml', styles);
  zip.file('meta.xml', meta);
  zip.file('settings.xml', settings);
  zip.file('META-INF/manifest.xml', manifest);
  return zip.generateAsync({ type: 'blob', mimeType });
}
