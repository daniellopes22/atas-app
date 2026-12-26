/**
 * @fileoverview Mapeadores de domínio (`ARPItem` -> linhas de planilha) e sanitização
 * anti-Formula Injection (CWE-1236) para Google Sheets, Excel Online e exportação local.
 *
 * @module lib/sheetMapping
 */
import { ARPItem, SheetRowConsumo, SheetRowPermanente, SheetRowContrato, SheetType } from '@/types';
import { enrichWithPncpLinks, formatContatoPlanilha } from './links';
import { FornecedorContato } from '@/types';

/**
 * Neutraliza textos iniciados por caracteres interpretados como fórmula por planilhas.
 *
 * @description Previne Spreadsheet Formula Injection (CWE-1236) prefixando apóstrofo simples (`'`)
 * quando o valor começa com `=`, `+`, `-`, `@`, `\t` ou `\r`.
 *
 * @param {string} value - Texto de célula proveniente de API externa ou entrada do usuário
 * @returns {string} Texto seguro para gravação em célula
 */
export function sanitizeSpreadsheetText(value: string): string {
  return /^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function saldoConfirmado(item: ARPItem): boolean {
  const saldo = item.saldoAdesao;
  return !!saldo && (saldo.statusValidacao === 'validado_oficial' || saldo.statusValidacao === 'validado_sem_adesoes') && saldo.quantidadeAceitaCompleta !== false;
}

function statusSaldo(item: ARPItem): string {
  const saldo = item.saldoAdesao;
  if (saldo?.aceitaAdesao === false) return 'Não permite adesão';
  if (saldo?.indicador === 'vencido') return 'Vencido';
  if (!saldoConfirmado(item)) return 'Saldo não confirmado';
  return saldo?.indicador === 'esgotado' ? 'Esgotado' : saldo?.indicador === 'reduzido' ? 'Saldo Reduzido' : 'Disponível';
}

/**
 * Mapeia um item ARP para o layout de 23 colunas da aba `"Atas - Mat. Consumo"`.
 *
 * @param {ARPItem} item - Item da ARP retornado pela busca/detalhes
 * @param {number} rowIndex - Índice da linha de destino (reservado para fórmulas futuras)
 * @param {FornecedorContato} [contato] - Dados cadastrais do fornecedor obtidos via BrasilAPI
 * @returns {SheetRowConsumo} Objeto estruturado na ordem exata das colunas de Consumo
 */
export function mapToConsumoRow(item: ARPItem, rowIndex: number, contato?: FornecedorContato): SheetRowConsumo {
  const enriched = enrichWithPncpLinks(item);
  const withSaldo = enriched;
  
  const quant = `=O${rowIndex}`;
  const valorTotalAta = `=F${rowIndex}*D${rowIndex}`;
  const diferenca = `=IFERROR((F${rowIndex}-E${rowIndex})/E${rowIndex},"")`;
  const quantDispAdesao = `=ROUNDDOWN(N${rowIndex}/2,0)`;
  const saldoAdesao = `=IF(P${rowIndex}="","",MAX(0,MIN(O${rowIndex},2*N${rowIndex}-P${rowIndex})))`;
  
  const contatoFormatado = formatContatoPlanilha(contato || withSaldo.contatoFornecedor || {
    cnpj: withSaldo.niFornecedor || '',
    razaoSocial: withSaldo.nomeRazaoSocialFornecedor || '',
  });
  
  return {
    material: sanitizeSpreadsheetText(item.descricaoItem),
    catmat: sanitizeSpreadsheetText(item.codigoCatmat),
    marcaModelo: sanitizeSpreadsheetText(item.marcaModelo || ''),
    quant,
    valorUnitEstimado: item.valorUnitarioEstimado ?? '',
    valorUnitAta: item.valorUnitarioAta,
    valorTotalAta,
    diferenca,
    uasg: sanitizeSpreadsheetText(`${item.uasg} - ${item.orgaoNome}`),
    pregao: sanitizeSpreadsheetText(item.numeroCompra),
    numAta: sanitizeSpreadsheetText(item.numeroAta),
    item: item.numeroItem ? item.numeroItemAta : '',
    validadeAta: sanitizeSpreadsheetText(item.dataVigenciaFinal.split('T')[0]),
    quantAta: item.quantidadeAta,
    quantDispAdesao,
    autorizados: saldoConfirmado(withSaldo) ? withSaldo.saldoAdesao?.quantidadeAutorizada ?? '' : '',
    saldoAdesao,
    contato: sanitizeSpreadsheetText(contatoFormatado),
    linkAtaPncp: enriched.linkAtaPncp || '',
    linkSaldoAdesao: enriched.linkAtaPncp || '', // Link para o PNCP como saldo
    linkEditalPncp: enriched.linkEditalPncp || '',
    linkPropostaItem: enriched.linkPropostaItem || '',
    status: statusSaldo(withSaldo),
    regularidade: 'Não verificada',
  };
}

/**
 * Mapeia um item ARP para o layout de 23 colunas da aba `"Atas - Mat. Permanente"`.
 *
 * @param {ARPItem} item - Item da ARP retornado pela busca/detalhes
 * @param {number} rowIndex - Índice da linha de destino
 * @param {FornecedorContato} [contato] - Dados cadastrais do fornecedor obtidos via BrasilAPI
 * @returns {SheetRowPermanente} Objeto estruturado na ordem das colunas de Material Permanente
 */
export function mapToPermanenteRow(item: ARPItem, rowIndex: number, contato?: FornecedorContato): SheetRowPermanente {
  const enriched = enrichWithPncpLinks(item);
  const withSaldo = enriched;
  
  const dispAdesao = `=ROUNDDOWN(D${rowIndex}/2,0)`;
  const valorTotal = `=E${rowIndex}*F${rowIndex}`;
  
  const contatoFormatado = formatContatoPlanilha(contato || withSaldo.contatoFornecedor || {
    cnpj: withSaldo.niFornecedor || '',
    razaoSocial: withSaldo.nomeRazaoSocialFornecedor || '',
  });
  
  return {
    idAtaPncp: enriched.linkAtaPncp || '',
    material: sanitizeSpreadsheetText(item.descricaoItem),
    marcaModelo: sanitizeSpreadsheetText(item.marcaModelo || ''),
    quantAta: item.quantidadeAta,
    dispAdesao,
    valorUnitario: item.valorUnitarioAta,
    valorTotal,
    uasg: sanitizeSpreadsheetText(`${item.uasg} - ${item.orgaoNome}`),
    pregao: sanitizeSpreadsheetText(item.numeroCompra),
    numAta: sanitizeSpreadsheetText(item.numeroAta),
    item: item.numeroItem ? item.numeroItemAta.toString() : '',
    validadeAta: sanitizeSpreadsheetText(item.dataVigenciaFinal.split('T')[0]),
    processoSipac: '',
    contato: sanitizeSpreadsheetText(contatoFormatado),
    status: statusSaldo(withSaldo),
    linkSaldoAdesao: enriched.linkAtaPncp || '',
    linkItemPncp: enriched.linkAtaPncp || '',
    linkProposta: enriched.linkPropostaItem || '',
    notaEmpenho: '',
    contrato: '',
    vigencia: '',
    gestaoContrato: '',
    diasEncerramento: '',
    regularidade: 'Não verificada',
  };
}

/**
 * Mapeia um item ARP para o layout de 24 colunas da aba `"Atas - Contratos"`.
 *
 * @param {ARPItem} item - Item da ARP retornado pela busca/detalhes
 * @param {number} rowIndex - Índice da linha de destino
 * @param {FornecedorContato} [contato] - Dados cadastrais do fornecedor obtidos via BrasilAPI
 * @returns {SheetRowContrato} Objeto estruturado na ordem das colunas de Contratos
 */
export function mapToContratoRow(item: ARPItem, rowIndex: number, contato?: FornecedorContato): SheetRowContrato {
  const enriched = enrichWithPncpLinks(item);
  const withSaldo = enriched;
  
  const quantDispAdesao = `=ROUNDDOWN(K${rowIndex}/2,0)`;
  const saldoAdesao = `=IF(M${rowIndex}="","",MAX(0,MIN(L${rowIndex},2*K${rowIndex}-M${rowIndex})))`;
  
  const contatoFormatado = formatContatoPlanilha(contato || withSaldo.contatoFornecedor || {
    cnpj: withSaldo.niFornecedor || '',
    razaoSocial: withSaldo.nomeRazaoSocialFornecedor || '',
  });
  
  return {
    material: sanitizeSpreadsheetText(item.descricaoItem),
    marcaModelo: sanitizeSpreadsheetText(item.marcaModelo || ''),
    quant: `=L${rowIndex}`,
    valorUnitario: item.valorUnitarioAta,
    valorTotal: `=D${rowIndex}*C${rowIndex}`,
    uasg: sanitizeSpreadsheetText(`${item.uasg} - ${item.orgaoNome}`),
    pregao: sanitizeSpreadsheetText(item.numeroCompra),
    numAta: sanitizeSpreadsheetText(item.numeroAta),
    item: item.numeroItem ? item.numeroItemAta.toString() : '',
    validadeAta: sanitizeSpreadsheetText(item.dataVigenciaFinal.split('T')[0]),
    quantAta: item.quantidadeAta,
    quantDispAdesao,
    autorizados: saldoConfirmado(withSaldo) ? withSaldo.saldoAdesao?.quantidadeAutorizada ?? '' : '',
    saldoAdesao,
    processoSei: '',
    contato: sanitizeSpreadsheetText(contatoFormatado),
    status: statusSaldo(withSaldo),
    linkPesquisaAtas: `https://contratos.sistema.gov.br/transparencia/arp-item?palavra_chave=${encodeURIComponent(item.descricaoItem)}`,
    linkItemPncp: enriched.linkAtaPncp || '',
    notaEmpenho: '',
    contrato: '',
    vigencia: '',
    gestaoContrato: '',
    diasEncerramento: '',
    regularidade: 'Não verificada',
  };
}

/**
 * Serializa um array de linhas tipadas em matriz bidimensional para APIs de planilhas.
 *
 * @template T
 * @param {T[]} rows - Objetos mapeados (`SheetRowConsumo`, `SheetRowPermanente` ou `SheetRowContrato`)
 * @param {string[]} _headers - Lista de cabeçalhos associada (mantida para alinhamento de contrato)
 * @returns {(string | number)[][]} Matriz de valores compatível com Google Sheets e Microsoft Graph
 */
export function rowsToSheetValues<T extends object>(
  rows: T[], 
  _headers: string[]
): (string | number)[][] {
  return rows.map(row => Object.values(row).slice(0, _headers.length).map(value => value ?? ''));
}

export function rowsForGoogleAppend(items: ARPItem[], type: SheetType): (string | number)[][] {
  const { map, headers } = getSheetMapper(type);
  const formulaColumns = type === 'consumo' ? [3, 6, 7, 14, 16] : type === 'permanente' ? [4, 6] : [2, 4, 11, 13];
  return rowsToSheetValues(items.map(item => map(item, 3)), headers).map(row => row.map((value, index) =>
    formulaColumns.includes(index) && typeof value === 'string'
      ? value.replace(/\b([A-Z]+)3\b/g, (_, column: string) => `INDEX(${column}:${column},ROW())`)
      : value
  ));
}

/**
 * Retorna os 24 cabeçalhos da aba `"Atas - Mat. Consumo"`.
 * @returns {string[]}
 */
export function getConsumoHeaders(): string[] {
  return [
    'Material', 'CATMAT', 'Marca / Modelo', 'Quant.', 'Valor Unit. Estimado',
    'Valor Unit. Ata', 'Valor Total Ata', 'Diferença', 'UASG', 'Pregão',
    'Nº Ata', 'Item', 'Validade Ata', 'Quant. Ata', 'Quant. Disp. p/ Adesão',
    'Autorizados', 'Saldo p/ Adesão', 'Contato', 'Link Ata PNCP', 'Link Saldo de Adesão',
    'Link Edital PNCP', 'Link Proposta do Item', 'Status'
  ];
}

/**
 * Retorna os 24 cabeçalhos da aba `"Atas - Mat. Permanente"`.
 * @returns {string[]}
 */
export function getPermanenteHeaders(): string[] {
  return [
    'ID Ata PNCP', 'Material', 'Marca / Modelo', 'Quant.', 'Disponíveis p/ Adesão',
    'Valor Unitário', 'Valor Total (Máx. Adesão)', 'UASG (Órgão Gerenciador)',
    'Pregão', 'Nº Ata', 'Item', 'Validade Ata', 'Processo SIPAC', 'Contato',
    'Status', 'Link Saldo de Adesão', 'Link item - PNCP', 'Link - Proposta',
    'NOTA DE EMPENHO', 'CONTRATO', 'VIGÊNCIA', 'GESTÃO DO CONTRATO', 'DIAS P/ ENCERRAMENTO'
  ];
}

/**
 * Retorna os 25 cabeçalhos da aba `"Atas - Contratos"`.
 * @returns {string[]}
 */
export function getContratoHeaders(): string[] {
  return [
    'Material', 'Marca / Modelo', 'Quant.', 'Valor Unitário', 'Valor Total',
    'UASG', 'Pregão', 'Nº Ata', 'Item', 'Validade Ata', 'Quant. Ata',
    'Quant. Disp. p/ Adesão', 'Autorizados', 'Saldo p/ Adesão', 'Processo SEI',
    'Contato', 'Status', 'Link Pesquisa Atas', 'Link item - PNCP',
    'NOTA DE EMPENHO', 'CONTRATO', 'VIGÊNCIA', 'GESTÃO DO CONTRATO', 'DIAS P/ ENCERRAMENTO'
  ];
}

/**
 * Seleciona o par `{ map, headers }` correspondente ao tipo de aba informado.
 *
 * @param {SheetType} type - Tipo da aba (`'consumo' | 'permanente' | 'contratos'`)
 * @returns {{ map: Function; headers: string[] }} Função de mapeamento e cabeçalhos
 */
export function getSheetMapper(type: SheetType) {
  switch (type) {
    case 'consumo':
      return { 
        map: mapToConsumoRow, 
        headers: getConsumoHeaders() 
      };
    case 'permanente':
      return { 
        map: mapToPermanenteRow, 
        headers: getPermanenteHeaders() 
      };
    case 'contratos':
      return { 
        map: mapToContratoRow, 
        headers: getContratoHeaders() 
      };
    default:
      return { 
        map: mapToConsumoRow, 
        headers: getConsumoHeaders() 
      };
  }
}