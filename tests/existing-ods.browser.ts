import JSZip from 'jszip';
import type { ARPItem } from '../src/types';
import { getSheetMapper } from '../src/lib/sheetMapping';
import { updateExistingOds } from '../src/lib/existingOds';
import { importExistingSpreadsheet } from '../src/lib/existingSpreadsheetImport';

const table = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const office = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const mime = 'application/vnd.oasis.opendocument.spreadsheet';
const item = {
  numeroAta: '123/2025', numeroItem: '1', numeroItemAta: 1, uasg: '123456',
  numeroControlePncpAta: '',
  niFornecedor: '00111222000133', nomeRazaoSocialFornecedor: 'Fornecedor',
  descricaoItem: 'Material', codigoCatmat: '123', marcaModelo: 'Marca', orgaoNome: 'Órgão',
  numeroCompra: '10/2025', dataVigenciaFinal: '2027-01-01', quantidadeAta: 10,
  valorUnitarioAta: 3, valorUnitarioEstimado: 4,
} as ARPItem;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
async function fixture(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('mimetype', mime, { compression: 'STORE' });
  zip.file('META-INF/manifest.xml', '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>');
  zip.file('extra.bin', new Uint8Array([0, 1, 2, 255]));
  const headers = getSheetMapper('consumo').headers.map(value =>
    `<table:table-cell office:value-type="string"><text:p>${value.replace(/&/g, '&amp;')}</text:p></table:table-cell>`).join('');
  zip.file('content.xml', `<office:document-content xmlns:office="${office}" xmlns:table="${table}" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
    <office:body><office:spreadsheet>
    <table:table table:name="Atas - Mat. Consumo"><table:table-row>${headers}<table:table-cell table:number-columns-repeated="7"/><table:table-cell office:value-type="string"><text:p>Manual</text:p></table:table-cell></table:table-row>
    <table:table-row table:style-name="linha" table:number-rows-repeated="5"><table:table-cell table:style-name="celula" table:number-columns-repeated="40"/></table:table-row></table:table>
    <table:table table:name="Outra"><table:table-row><table:table-cell office:value-type="string"><text:p>Preservar</text:p></table:table-cell></table:table-row></table:table>
    </office:spreadsheet></office:body></office:document-content>`);
  return zip.generateAsync({ type: 'arraybuffer' });
}
async function importFixture(formulaIdentity = false): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('mimetype', mime, { compression: 'STORE' });
  zip.file('META-INF/manifest.xml', '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>');
  const headers = getSheetMapper('consumo').headers.map(value =>
    `<table:table-cell office:value-type="string"><text:p>${value}</text:p></table:table-cell>`).join('');
  const values = new Map<number, string>([
    [0, 'Material importado'], [1, '6661'], [2, 'Marca'], [5, '12.5'], [8, '123456 - Órgão'],
    [9, '10/2025'], [10, '12/2025'], [11, '4'], [12, '2027-01-01'], [13, '100'],
    [17, 'CNPJ 00.111.222/0001-33'],
  ]);
  const row = Array.from({ length: getSheetMapper('consumo').headers.length }, (_, index) => {
    if (index === 18) return '<table:table-cell><text:p><text:a xlink:href="https://pncp.gov.br/app/atas/00394494000136/2025/918/4">Ata PNCP</text:a></text:p></table:table-cell>';
    if (index === 10 && formulaIdentity) return '<table:table-cell table:formula="of:=1"><text:p>12/2025</text:p></table:table-cell>';
    const value = values.get(index) || '';
    return `<table:table-cell office:value-type="string"><text:p>${value}</text:p></table:table-cell>`;
  }).join('');
  zip.file('content.xml', `<office:document-content xmlns:office="${office}" xmlns:table="${table}" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:xlink="http://www.w3.org/1999/xlink">
    <office:body><office:spreadsheet><table:table table:name="Atas - Mat. Consumo">
    <table:table-row>${headers}</table:table-row><table:table-row>${row}</table:table-row>
    </table:table></office:spreadsheet></office:body></office:document-content>`);
  return zip.generateAsync({ type: 'arraybuffer' });
}
async function content(buffer: ArrayBuffer): Promise<{ zip: JSZip; doc: Document }> {
  const zip = await JSZip.loadAsync(buffer);
  const doc = new DOMParser().parseFromString(await zip.file('content.xml')!.async('string'), 'application/xml');
  return { zip, doc };
}
async function serialize(zip: JSZip, doc: Document): Promise<ArrayBuffer> {
  zip.file('content.xml', new XMLSerializer().serializeToString(doc));
  return zip.generateAsync({ type: 'arraybuffer' });
}
function cellAt(row: Element, column: number): Element {
  let position = 0;
  for (const cell of Array.from(row.children)) {
    const count = Number(cell.getAttributeNS(table, 'number-columns-repeated') || 1);
    if (column < position + count) return cell;
    position += count;
  }
  throw new Error(`Célula ${column} não encontrada.`);
}
function cover(row: Element, column: number): void {
  const cell = cellAt(row, column);
  assert(!cell.hasAttributeNS(table, 'number-columns-repeated'), 'Não é possível mesclar uma célula repetida neste teste.');
  row.replaceChild(row.ownerDocument.createElementNS(table, 'table:covered-table-cell'), cell);
}
async function expectError(operation: Promise<unknown>, message: string): Promise<void> {
  try { await operation; } catch { return; }
  throw new Error(message);
}
async function run(): Promise<void> {
  const imported = await importExistingSpreadsheet(await importFixture(), 'consumo', 'ods');
  assert(imported.items.length === 1 && imported.skippedRows.length === 0, 'Linha ODS identificável não foi importada.');
  assert(imported.items[0].numeroAta === '12/2025' && imported.items[0].uasg === '123456' &&
    imported.items[0].linkAtaPncp?.startsWith('https://pncp.gov.br/'), 'Dados principais da linha ODS foram perdidos.');
  const formulaImport = await importExistingSpreadsheet(await importFixture(true), 'consumo', 'ods');
  assert(formulaImport.items.length === 0 && formulaImport.skippedRows.includes(2),
    'A importação ODS aceitou identificador calculado por fórmula.');
  const source = await fixture();
  const first = await updateExistingOds(source, 'consumo', [item], 'append');
  assert(first.appended === 1 && first.skipped === 0, 'Não acrescentou o item.');
  const buffer = await first.blob.arrayBuffer();
  const { zip, doc } = await content(buffer);
  assert((await zip.file('extra.bin')!.async('uint8array')).join(',') === '0,1,2,255', 'Entrada adicional alterada.');
  assert(doc.getElementsByTagNameNS(table, 'table').length === 2 && doc.documentElement.textContent?.includes('Preservar'), 'Outra aba foi alterada.');
  assert(doc.documentElement.textContent?.includes('Manual') && doc.documentElement.textContent?.includes('Qtd. Caronas Solicitada'), 'Cabeçalhos não preservados.');
  const rows = doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row');
  const row = rows[1];
  assert(cellAt(row, 0).getAttributeNS(table, 'style-name') === 'celula', 'Estilo de célula não foi preservado.');
  const manual = cellAt(row, 4);
  manual.setAttributeNS(office, 'office:value', '42');
  const gap = cellAt(row, 30);
  assert(gap.getAttributeNS(table, 'number-columns-repeated') === '8', 'Espaço da coluna manual não encontrado.');
  gap.setAttributeNS(table, 'table:number-columns-repeated', '7');
  const extraCell = doc.createElementNS(table, 'table:table-cell');
  extraCell.setAttributeNS(office, 'office:value-type', 'string');
  const extraText = doc.createElementNS('urn:oasis:names:tc:opendocument:xmlns:text:1.0', 'text:p');
  extraText.textContent = 'Anotação adicional';
  extraCell.appendChild(extraText);
  row.insertBefore(extraCell, gap.nextSibling);
  const formula = cellAt(row, 3).getAttributeNS(table, 'formula');
  const edited = await serialize(zip, doc);
  const changedItem = { ...item, descricaoItem: 'Material atualizado', valorUnitarioAta: 99, situacaoSicaf: 'Ativo' };
  const replaced = await updateExistingOds(edited, 'consumo', [changedItem], 'replace');
  assert(replaced.replaced === 1 && replaced.skipped === 0, 'Não substituiu os dados do item.');
  const after = await content(await replaced.blob.arrayBuffer());
  const updatedRow = after.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[1];
  assert(cellAt(updatedRow, 0).textContent === 'Material atualizado' &&
    cellAt(updatedRow, 5).getAttributeNS(office, 'value') === '99', 'Valores do item não foram atualizados.');
  assert(cellAt(updatedRow, 4).getAttributeNS(office, 'value') === '42' &&
    cellAt(updatedRow, 3).getAttributeNS(table, 'formula') === formula &&
    cellAt(updatedRow, 30).textContent === 'Anotação adicional' &&
    cellAt(updatedRow, 36).textContent?.includes('Ativo') &&
    cellAt(updatedRow, 0).getAttributeNS(table, 'style-name') === 'celula', 'Dado manual, fórmula ou estilo foi alterado.');
  for (const kind of ['formula', 'link']) {
    const protectedRow = await content(edited);
    const material = cellAt(protectedRow.doc.getElementsByTagNameNS(table, 'table')[0]
      .getElementsByTagNameNS(table, 'table-row')[1], 0);
    if (kind === 'formula') material.setAttributeNS(table, 'table:formula', 'of:=1');
    else {
      const paragraph = material.getElementsByTagNameNS('*', 'p')[0];
      paragraph.textContent = '';
      const link = protectedRow.doc.createElementNS('urn:oasis:names:tc:opendocument:xmlns:text:1.0', 'text:a');
      link.textContent = 'Vínculo';
      paragraph.appendChild(link);
    }
    const protectedInput = await serialize(protectedRow.zip, protectedRow.doc);
    const result = await updateExistingOds(protectedInput, 'consumo', [changedItem], 'replace');
    assert(result.replaced === 0 && result.issues[0]?.reason === 'protected', `${kind} não foi protegido.`);
    const unchanged = new Uint8Array(await result.blob.arrayBuffer());
    assert(unchanged.length === protectedInput.byteLength &&
      unchanged.every((value, i) => value === new Uint8Array(protectedInput)[i]), 'Cópia protegida não está intacta.');
  }
  const duplicate = await updateExistingOds(buffer, 'consumo', [item], 'append');
  assert(duplicate.skipped === 1 && duplicate.appended === 0, 'Duplicidade não identificada.');
  assert(duplicate.issues[0]?.reason === 'duplicate', 'Motivo de duplicidade não informado.');
  const incomplete = await updateExistingOds(source, 'consumo', [{ ...item, niFornecedor: '' }], 'append');
  assert(incomplete.skipped === 1 && incomplete.appended === 0, 'Identidade incompleta não foi ignorada.');
  assert(incomplete.issues[0]?.reason === 'incomplete', 'Motivo de identidade incompleta não informado.');
  const merged = await content(buffer);
  const mergedRow = merged.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[1];
  cellAt(mergedRow, 0).setAttributeNS(table, 'table:number-columns-spanned', '2');
  cover(mergedRow, 1);
  const mergedBuffer = await serialize(merged.zip, merged.doc);
  const protectedMerge = await updateExistingOds(mergedBuffer, 'consumo', [item], 'replace');
  assert(protectedMerge.skipped === 1 && protectedMerge.issues[0]?.reason === 'protected',
    'A linha mesclada não foi protegida contra substituição.');
  const distinct = { ...item, numeroAta: '999/2025', numeroItem: '2', numeroItemAta: 2 };
  assert((await updateExistingOds(mergedBuffer, 'consumo', [distinct], 'append', true)).appended === 1,
    'Mesclagem não relacionada bloqueou um item distinto.');
  assert((await updateExistingOds(mergedBuffer, 'consumo', [item], 'append', true)).issues[0]?.reason === 'duplicate',
    'Identidade completa de linha mesclada não foi identificada como duplicada.');
  const vertical = await content(buffer);
  const verticalSheet = vertical.doc.getElementsByTagNameNS(table, 'table')[0];
  const firstRow = verticalSheet.getElementsByTagNameNS(table, 'table-row')[1];
  const secondRow = firstRow.cloneNode(true) as Element;
  cellAt(secondRow, 11).setAttributeNS(office, 'office:value', '2');
  const uasgParagraph = cellAt(firstRow, 8).getElementsByTagNameNS('*', 'p')[0];
  const uasgSpan = vertical.doc.createElementNS('urn:oasis:names:tc:opendocument:xmlns:text:1.0', 'text:span');
  uasgSpan.textContent = uasgParagraph.textContent;
  uasgParagraph.textContent = '';
  uasgParagraph.appendChild(uasgSpan);
  for (const column of [8, 17]) {
    cellAt(firstRow, column).setAttributeNS(table, 'table:number-rows-spanned', '2');
    cover(secondRow, column);
  }
  verticalSheet.insertBefore(secondRow, firstRow.nextSibling);
  const verticalBuffer = await serialize(vertical.zip, vertical.doc);
  const secondItem = { ...item, numeroItem: '2', numeroItemAta: 2 };
  const verticalMatch = await updateExistingOds(verticalBuffer, 'consumo', [secondItem], 'replace', true);
  assert(verticalMatch.issues[0]?.reason === 'protected' && verticalMatch.replaced === 0,
    'Linha coberta por mesclagem vertical não foi reconhecida e protegida.');
  const collision = { ...secondItem, niFornecedor: '11999999000111' };
  assert((await updateExistingOds(verticalBuffer, 'consumo', [collision], 'append', true)).issues[0]?.reason === 'ambiguous',
    'Colisão de fornecedor na linha com âncoras verticais não foi detectada.');
  const differentUasg = { ...secondItem, uasg: '654321' };
  assert((await updateExistingOds(verticalBuffer, 'consumo', [differentUasg], 'append', true)).appended === 1,
    'UASG obtida da âncora vertical bloqueou item de órgão distinto.');
  const horizontal = await content(buffer);
  const horizontalRow = horizontal.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[1];
  cellAt(horizontalRow, 8).setAttributeNS(table, 'table:number-columns-spanned', '2');
  cover(horizontalRow, 9);
  const horizontalBuffer = await serialize(horizontal.zip, horizontal.doc);
  assert((await updateExistingOds(horizontalBuffer, 'consumo', [item], 'append', true)).issues[0]?.reason === 'duplicate',
    'Identidade com âncora horizontal não foi reconhecida.');
  const sharedIdentity = await content(buffer);
  const sharedRow = sharedIdentity.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[1];
  const sharedAnchor = cellAt(sharedRow, 10);
  sharedAnchor.setAttributeNS(table, 'table:number-columns-spanned', '2');
  cover(sharedRow, 11);
  const sharedBuffer = await serialize(sharedIdentity.zip, sharedIdentity.doc);
  assert((await updateExistingOds(sharedBuffer, 'consumo', [distinct], 'append', true)).issues[0]?.reason === 'ambiguous',
    'A conferência ignorou uma identidade com ata e item mesclados.');
  sharedAnchor.getElementsByTagNameNS('*', 'p')[0].textContent = '';
  const emptyShared = await serialize(sharedIdentity.zip, sharedIdentity.doc);
  assert((await updateExistingOds(emptyShared, 'consumo', [distinct], 'append')).issues[0]?.reason === 'ambiguous',
    'A linha sem ata/item foi ignorada sem conferência.');
  assert((await updateExistingOds(emptyShared, 'consumo', [distinct], 'append', true)).appended === 1,
    'A conferência não liberou uma linha realmente sem ata/item.');
  const unidentified = await content(source);
  const sheet = unidentified.doc.getElementsByTagNameNS(table, 'table')[0];
  const unknownRow = unidentified.doc.createElementNS(table, 'table:table-row');
  const unknownCell = unidentified.doc.createElementNS(table, 'table:table-cell');
  unknownCell.setAttributeNS(office, 'office:value-type', 'string');
  const p = unidentified.doc.createElementNS('urn:oasis:names:tc:opendocument:xmlns:text:1.0', 'text:p');
  p.textContent = 'Anotação existente';
  unknownCell.appendChild(p);
  unknownRow.appendChild(unknownCell);
  sheet.insertBefore(unknownRow, sheet.getElementsByTagNameNS(table, 'table-row')[1]);
  const withUnknown = await serialize(unidentified.zip, unidentified.doc);
  assert((await updateExistingOds(withUnknown, 'consumo', [item], 'append')).skipped === 1, 'Linha não identificada foi ignorada sem conferência.');
  assert((await updateExistingOds(withUnknown, 'consumo', [item], 'append', true)).appended === 1, 'Conferência explícita não foi encaminhada.');
  const inconsistent = { ...item, contatoFornecedor: { cnpj: '11999999000111', razaoSocial: 'Outro' } };
  assert((await updateExistingOds(source, 'consumo', [inconsistent], 'append')).skipped === 1, 'CNPJ divergente foi gravado.');
  const person = { ...item, niFornecedor: '12345678901' };
  const personAdded = await updateExistingOds(source, 'consumo', [person], 'append');
  assert(personAdded.appended === 1, 'CPF da API não foi reconhecido.');
  const personSheet = await content(await personAdded.blob.arrayBuffer());
  const personRow = personSheet.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[1];
  const contact = cellAt(personRow, 17).getElementsByTagNameNS('*', 'p')[0];
  contact.textContent = 'Fornecedor: 123.456.789-01; telefone: 21999999999';
  const formattedCpf = await serialize(personSheet.zip, personSheet.doc);
  assert((await updateExistingOds(formattedCpf, 'consumo', [person], 'replace')).replaced === 1,
    'CPF formatado não foi reconhecido na planilha.');
  contact.textContent = 'Telefone: 12345678901';
  const phoneOnly = await serialize(personSheet.zip, personSheet.doc);
  const ambiguousPhone = await updateExistingOds(phoneOnly, 'consumo', [person], 'replace');
  assert(ambiguousPhone.skipped === 1 && ambiguousPhone.issues[0]?.reason === 'ambiguous',
    'Telefone sem identificação foi confundido com CPF.');
  contact.textContent = 'CPF: 12345678901; Telefone: 21999999999';
  const labelledCpf = await serialize(personSheet.zip, personSheet.doc);
  assert((await updateExistingOds(labelledCpf, 'consumo', [person], 'replace')).replaced === 1,
    'CPF sem formatação e com rótulo não foi reconhecido.');
  const equivalent = await content(source);
  const headerRow = equivalent.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[0];
  const headerParagraph = cellAt(headerRow, 4).getElementsByTagNameNS('*', 'p')[0];
  headerParagraph.textContent = 'Valor Unitário';
  headerParagraph.appendChild(equivalent.doc.createElementNS('urn:oasis:names:tc:opendocument:xmlns:text:1.0', 'text:line-break'));
  headerParagraph.appendChild(equivalent.doc.createTextNode('  Estimado '));
  cellAt(headerRow, 18).getElementsByTagNameNS('*', 'p')[0].textContent = 'Link Ata';
  assert((await updateExistingOds(await serialize(equivalent.zip, equivalent.doc), 'consumo', [item], 'append')).appended === 1,
    'Cabeçalhos equivalentes não foram reconhecidos.');
  const swapped = await content(source);
  const swappedHeader = swapped.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[0];
  const firstHeader = cellAt(swappedHeader, 0);
  const secondHeader = cellAt(swappedHeader, 1);
  swappedHeader.insertBefore(secondHeader, firstHeader);
  await expectError(updateExistingOds(await serialize(swapped.zip, swapped.doc), 'consumo', [item], 'append'),
    'Colunas em posições trocadas foram aceitas.');
  const millionRows = await content(source);
  millionRows.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[1]
    .setAttributeNS(table, 'table:number-rows-repeated', '1048575');
  const largeResult = await updateExistingOds(await serialize(millionRows.zip, millionRows.doc), 'consumo', [item], 'append');
  assert(largeResult.appended === 1, 'Linhas vazias repetidas até o limite não foram aceitas.');
  const largeDoc = (await content(await largeResult.blob.arrayBuffer())).doc;
  const largeRows = largeDoc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row');
  assert(largeRows[2].getAttributeNS(table, 'number-rows-repeated') === '1048574', 'Repetição das demais linhas foi alterada.');
  const excessive = await content(source);
  excessive.doc.getElementsByTagNameNS(table, 'table')[0].getElementsByTagNameNS(table, 'table-row')[1]
    .setAttributeNS(table, 'table:number-rows-repeated', '1048576');
  await expectError(updateExistingOds(await serialize(excessive.zip, excessive.doc), 'consumo', [item], 'append'),
    'Repetição excessiva foi aceita.');
  const signed = await content(source);
  signed.zip.file('META-INF/documentsignatures.xml', '<signature/>');
  await expectError(updateExistingOds(await signed.zip.generateAsync({ type: 'arraybuffer' }), 'consumo', [item], 'append'),
    'Documento assinado foi aceito.');
  const forged = source.slice(0);
  const bytes = new Uint8Array(forged);
  const data = new DataView(forged);
  for (let offset = 0; offset + 46 < bytes.length; offset++) {
    if (data.getUint32(offset, true) !== 0x02014b50) continue;
    const length = data.getUint16(offset + 28, true);
    if (new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + length)) !== 'extra.bin') continue;
    const local = data.getUint32(offset + 42, true);
    data.setUint32(offset + 24, 1, true);
    data.setUint32(local + 22, 1, true);
    break;
  }
  await expectError(updateExistingOds(forged, 'consumo', [item], 'append'),
    'Expansão maior que o tamanho declarado foi aceita.');
  const protectedSheet = await content(source);
  protectedSheet.doc.getElementsByTagNameNS(table, 'table')[0].setAttributeNS(table, 'table:protected', 'true');
  const protectedBuffer = await serialize(protectedSheet.zip, protectedSheet.doc);
  const protectedResult = await updateExistingOds(protectedBuffer, 'consumo', [item], 'append');
  assert(protectedResult.issues[0]?.reason === 'protected' && protectedResult.blob.size === protectedBuffer.byteLength,
    'Proteção da aba não foi informada.');
  await expectError(updateExistingOds(source, 'contratos', [item], 'append'), 'Aba ausente foi aceita.');
  await expectError(updateExistingOds(new Uint8Array([1, 2, 3]).buffer, 'consumo', [item], 'append'), 'Arquivo inválido foi aceito.');
}

run().then(() => { document.querySelector('#result')!.textContent = 'PASSOU'; })
  .catch(error => { document.querySelector('#result')!.textContent = `FALHOU: ${error.stack || error}`; });
