import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { ARPItem } from '../src/types';
import { getConsumoHeaders } from '../src/lib/sheetMapping';
import { updateExistingXlsx } from '../src/lib/existingXlsx';
import { importExistingSpreadsheet } from '../src/lib/existingSpreadsheetImport';

const item = {
  numeroControlePncpAta: '00394494000136-1-000918/2025-000004',
  numeroAtaRegistroPreco: '00012/2025', numeroAta: '00012/2025', numeroItem: '04', numeroItemAta: 4,
  niFornecedor: '00394494000136', nomeRazaoSocialFornecedor: 'Fornecedor',
  descricaoItem: '=Material', codigoCatmat: '6661', marcaModelo: 'Modelo',
  valorUnitarioEstimado: 10, valorUnitarioAta: 12.5, quantidadeAta: 100,
  uasg: '153178', codigoUnidadeGerenciadora: '153178', orgaoNome: 'Órgão',
  numeroCompra: '900142025', dataVigenciaFinal: '2026-12-31',
} as ARPItem;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function fixture(supplier = 'CNPJ 00.394.494/0001-36', includeLink = false): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Atas - Mat. Consumo');
  ws.getRow(2).values = getConsumoHeaders();
  ws.getCell('A3').value = 'Material existente';
  ws.getCell('F3').value = 10;
  ws.getCell('D3').value = { formula: 'O3' };
  ws.getCell('I3').value = '153178 - Órgão';
  ws.getCell('K3').value = '12/2025';
  ws.getCell('L3').value = '4';
  ws.getCell('M3').value = new Date('2025-12-31T00:00:00Z');
  ws.getCell('M3').numFmt = 'dd/mm/yyyy';
  ws.getCell('N3').value = 100;
  ws.getCell('R3').value = supplier;
  if (includeLink) ws.getCell('S3').value = { text: 'Ata PNCP', hyperlink: 'https://pncp.gov.br/app/atas/00394494000136/2025/918/4' };
  ws.getCell('AA3').value = 'Anotação manual';
  wb.addWorksheet('Outra aba').getCell('A1').value = 'Preservado';
  return new Blob([await wb.xlsx.writeBuffer()]).arrayBuffer();
}

async function run(): Promise<void> {
  const source = await fixture();
  const result = await updateExistingXlsx(source, 'consumo', [item], 'replace');
  assert(result.replaced === 1 && result.skipped === 0, `O item não foi atualizado: ${JSON.stringify(result.issues)}.`);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await result.blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Atas - Mat. Consumo')!;
  assert(sheet.getCell('A3').value === "'=Material", 'Texto externo não foi protegido.');
  assert(sheet.getCell('AA3').value === 'Anotação manual', 'Anotação manual foi alterada.');
  assert((sheet.getCell('D3').value as ExcelJS.CellFormulaValue).formula === 'O3', 'Fórmula foi alterada.');
  assert((sheet.getCell('M3').value as Date).toISOString().slice(0, 10) === '2026-12-31', 'A data não foi preservada como data.');
  assert(workbook.getWorksheet('Outra aba')!.getCell('A1').value === 'Preservado', 'Outra aba foi alterada.');
  assert(sheet.getCell('AB2').value === 'Qtd. Caronas Solicitada', 'Colunas de saldo não foram acrescentadas.');
  const importSource = await fixture('CNPJ 00.394.494/0001-36', true);
  const imported = await importExistingSpreadsheet(importSource, 'consumo', 'xlsx');
  assert(imported.items.length === 1 && imported.skippedRows.length === 0, 'Linha identificável não foi importada.');
  assert(imported.items[0].numeroAta === '12/2025' && imported.items[0].numeroItem === '4' &&
    imported.items[0].uasg === '153178' && imported.items[0].quantidadeAta === 100,
  'Identificadores ou quantitativos da linha não foram importados.');
  assert(imported.items[0].linkAtaPncp === 'https://pncp.gov.br/app/atas/00394494000136/2025/918/4',
    'O link direto do PNCP não foi importado.');

  const duplicate = await updateExistingXlsx(source, 'consumo', [item], 'append');
  assert(duplicate.appended === 0 && duplicate.issues[0]?.reason === 'duplicate', 'Duplicidade não identificada.');
  const uncertain = await updateExistingXlsx(await fixture('Fornecedor sem identificação'), 'consumo', [item], 'replace');
  assert(uncertain.replaced === 0 && uncertain.issues[0]?.reason === 'ambiguous', 'Identidade incompleta não foi protegida.');
  const divergent = { ...item, contatoFornecedor: { cnpj: '11999999000111', razaoSocial: 'Outro' } };
  const unsafe = await updateExistingXlsx(source, 'consumo', [divergent], 'replace');
  assert(unsafe.replaced === 0 && unsafe.issues[0]?.reason === 'ambiguous', 'Identidade divergente foi aceita.');
  const formulaWorkbook = new ExcelJS.Workbook();
  await formulaWorkbook.xlsx.load(source);
  const formulaSheet = formulaWorkbook.getWorksheet('Atas - Mat. Consumo')!;
  formulaSheet.getCell('K3').value = { formula: '1', result: 1 };
  formulaSheet.getCell('L3').value = { formula: '1', result: 1 };
  const formulaSource = await new Blob([await formulaWorkbook.xlsx.writeBuffer()]).arrayBuffer();
  const formulaIdentity = await updateExistingXlsx(formulaSource, 'consumo', [item], 'append', true);
  assert(formulaIdentity.appended === 0 && formulaIdentity.issues[0]?.reason === 'ambiguous',
    'Fórmulas na identificação foram tratadas como números ausentes.');
  const formulaImport = await importExistingSpreadsheet(formulaSource, 'consumo', 'xlsx');
  assert(formulaImport.items.length === 0 && formulaImport.skippedRows.includes(3),
    'A importação aceitou uma linha cuja identificação depende de fórmulas.');

  const zip = new JSZip();
  zip.file('data.txt', 'unique-corruption-marker');
  const corrupt = await zip.generateAsync({ type: 'uint8array' });
  const marker = new TextEncoder().encode('unique-corruption-marker');
  const start = corrupt.findIndex((value, i) => value === marker[0] && marker.every((byte, j) => corrupt[i + j] === byte));
  assert(start >= 0, 'Não foi possível preparar o arquivo corrompido.');
  corrupt[start] ^= 1;
  const damaged = new ArrayBuffer(corrupt.length);
  new Uint8Array(damaged).set(corrupt);
  let rejected = false;
  try { await updateExistingXlsx(damaged, 'consumo', [item], 'append'); }
  catch { rejected = true; }
  assert(rejected, 'Arquivo corrompido foi aceito.');
}

run().then(() => { document.querySelector('#result')!.textContent = 'PASSOU'; })
  .catch(error => { document.querySelector('#result')!.textContent = `FALHOU: ${error.stack || error}`; });
