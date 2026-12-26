/**
 * @fileoverview Utilitários de links PNCP/Comprasnet e cálculo de saldo de adesão
 * conforme Lei 14.133/2021.
 * Inclui re-exports do módulo de certidões para links de portais e cópia segura de CNPJ.
 *
 * @module lib/links
 */
import { ARPItem, FornecedorContato, SaldoAdesao } from '@/types';
import {
  sanitizeCnpj,
  getCertidoesPortais,
  copyCnpjToClipboard,
  formatarResumoRegularidade,
  type PortalCertidao,
} from './certidoes-links';

// Re-exporta funções de certidões para manter compatibilidade com código existente
export { sanitizeCnpj, getCertidoesPortais, copyCnpjToClipboard, formatarResumoRegularidade };
export type { PortalCertidao };

/**
 * Valida e normaliza uma URL garantindo estritamente protocolo `https:`.
 *
 * @description Previne injeção de esquemas inseguros (`javascript:`, `data:`, `http:`)
 * antes de gravar links em células de planilhas ou renderizar âncoras na UI.
 *
 * @param {string} value - URL candidata a validação
 * @returns {string} URL normalizada se válida e HTTPS; caso contrário string vazia
 */
export function safeHttpsUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

/**
 * Converte o identificador PNCP da Ata no link web oficial da Ata no portal PNCP.
 *
 * @description O padrão da API Compras.gov.br (`CNPJ-MODALIDADE-SEQCOMPRA/ANO-SEQATA`)
 * possui zeros à esquerda que devem ser removidos ao montar a rota REST do portal PNCP.
 *
 * @param {string} numeroControlePncpAta - Código de controle PNCP (ex: `"00394494000136-1-000918/2025-000004"`)
 * @returns {string} URL HTTPS da Ata no PNCP ou string vazia se o formato for inválido
 *
 * @example
 * convertToPncpAtaLink('00394494000136-1-000918/2025-000004')
 * // => 'https://pncp.gov.br/app/atas/00394494000136/2025/918/4'
 */
export function convertToPncpAtaLink(numeroControlePncpAta: string): string {
  const match = numeroControlePncpAta.match(/^(\d{14})-(\d)-(\d{6})\/(\d{4})-(\d+)$/);
  if (!match) return '';

  const [, cnpj, , seqCompra, ano, seqAta] = match;
  const seqCompraLimpo = parseInt(seqCompra, 10).toString();
  const seqAtaLimpo = parseInt(seqAta, 10).toString();

  return safeHttpsUrl(`https://pncp.gov.br/app/atas/${cnpj}/${ano}/${seqCompraLimpo}/${seqAtaLimpo}`);
}

/**
 * Converte o identificador PNCP da Ata no link web do Edital da contratação no PNCP.
 *
 * @param {string} numeroControlePncpAta - Código de controle PNCP da Ata
 * @returns {string} URL HTTPS do Edital no PNCP ou string vazia se inválido
 *
 * @example
 * convertToPncpEditalLink('00394494000136-1-000918/2025-000004')
 * // => 'https://pncp.gov.br/app/editais/00394494000136/2025/918'
 */
export function convertToPncpEditalLink(numeroControlePncpAta: string): string {
  const match = numeroControlePncpAta.match(/^(\d{14})-(\d)-(\d{6})\/(\d{4})-(\d+)$/);
  if (!match) return '';

  const [, cnpj, , seqCompra, ano] = match;
  const seqCompraLimpo = parseInt(seqCompra, 10).toString();

  return safeHttpsUrl(`https://pncp.gov.br/app/editais/${cnpj}/${ano}/${seqCompraLimpo}`);
}

/**
 * Gera o link direto de acompanhamento da proposta do item no Comprasnet Web.
 *
 * @description O identificador `compra` do Comprasnet concatena:
 * `UASG (6 dígitos) + código de modalidade "05" (Pregão) + número do pregão (9 dígitos)`.
 *
 * @param {ARPItem} item - Item de ARP contendo `codigoUnidadeGerenciadora`/`uasg`, `numeroCompra` e `numeroItem`
 * @returns {string} URL HTTPS da proposta do item no Comprasnet
 *
 * @example
 * // UASG 153178 + "05" + Pregão 900142025 => compra=15317805900142025
 */
export function convertToPropostaItemLink(item: ARPItem): string {
  if (!/^\d{1,6}$/.test(item.codigoUnidadeGerenciadora || item.uasg || '') ||
      !/^\d+$/.test(item.numeroCompra || '') || !/^\d+$/.test(item.numeroItem || '')) return '';
  const uasg = (item.codigoUnidadeGerenciadora || item.uasg || '').padStart(6, '0');
  const pregao = (item.numeroCompra || '').replace(/\D/g, '').padStart(9, '0');
  const numeroItem = item.numeroItem || String(item.numeroItemAta || '');

  const modalidade = /^\d{1,2}$/.test(item.codigoModalidadeCompra || '')
    ? item.codigoModalidadeCompra.padStart(2, '0')
    : '05';
  const compraId = `${uasg}${modalidade}${pregao}`;

  return safeHttpsUrl(`https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra/item/${numeroItem}?compra=${compraId}`);
}

/**
 * Enriquece um item ARP com os três links oficiais derivados (Ata PNCP, Edital PNCP e Proposta Comprasnet).
 *
 * @param {ARPItem} item - Item de ARP bruto ou parcialmente enriquecido
 * @returns {ARPItem} Novo objeto `ARPItem` com `linkAtaPncp`, `linkEditalPncp` e `linkPropostaItem`
 */
export function enrichWithPncpLinks(item: ARPItem): ARPItem {
  return {
    ...item,
    linkAtaPncp: safeHttpsUrl(item.linkAtaPncp || '') || convertToPncpAtaLink(item.numeroControlePncpAta),
    linkEditalPncp: safeHttpsUrl(item.linkEditalPncp || '') || convertToPncpEditalLink(item.numeroControlePncpAta),
    linkPropostaItem: convertToPropostaItemLink(item),
  };
}

/**
/**
 * Formata os dados do fornecedor no bloco multilinha exigido pela planilha institucional.
 *
 * @param {FornecedorContato | null} contato - Dados de contato retornados pela BrasilAPI ou `null`
 * @returns {string} Bloco formatado com rótulos `CNPJ`, `RAZÃO SOCIAL`, `E-MAIL` e `TELEFONE`
 */
export function formatContatoPlanilha(contato: FornecedorContato | null): string {
  if (!contato) return 'CNPJ: \nRAZÃO SOCIAL: \nE-MAIL: \nTELEFONE: ';

  return `CNPJ: ${contato.cnpj}\nRAZÃO SOCIAL: ${contato.razaoSocial}\nE-MAIL: ${contato.email || ''}\nTELEFONE: ${contato.telefone || ''}`;
}

/**
 * Calcula o saldo disponível para adesão ("carona") conforme os limites da Lei nº 14.133/2021.
 *
 * @description Regras legais implementadas:
 * - **Art. 86, § 4º**: cada órgão/entidade não participante pode aderir até **50%** da quantidade homologada (`Math.floor(quantidadeAta / 2)`).
 * - **Art. 86, § 5º**: o somatório das adesões não pode exceder o **dobro** da quantidade registrada (`(quantidadeAta * 2) - quantidadeAutorizada`).
 * - Saldo efetivo do órgão solicitante: `min(limiteOrgaoCarona, saldoGlobalRestante)`.
 * - Indicador `'reduzido'` quando o saldo restante for $\le 20\%$ do teto individual.
 *
 * @param {number} quantidadeAta - Quantidade total homologada na ARP
 * @param {number} [quantidadeAutorizada=0] - Soma já autorizada a outros órgãos carona
 * @returns {SaldoAdesao} Estrutura completa de saldos e indicador semafórico
 */
export function calcularSaldoAdesao(
  quantidadeAta: number,
  quantidadeAutorizada: number = 0
): SaldoAdesao {
  const limiteOrgaoCarona = Math.floor(quantidadeAta / 2);
  const saldoGlobalRestante = Math.max(0, (quantidadeAta * 2) - quantidadeAutorizada);
  const saldoDisponivelOrgao = Math.min(limiteOrgaoCarona, saldoGlobalRestante);

  let indicador: SaldoAdesao['indicador'] = 'disponivel';
  if (saldoDisponivelOrgao <= 0) {
    indicador = 'esgotado';
  } else if (saldoDisponivelOrgao <= limiteOrgaoCarona * 0.2) {
    indicador = 'reduzido';
  }

  return {
    quantidadeHomologada: quantidadeAta,
    limiteOrgaoCarona,
    quantidadeAutorizada,
    saldoGlobalRestante,
    saldoDisponivelOrgao,
    indicador,
    fonte: 'estimativa',
    statusValidacao: 'fallback_teto_legal',
    tetoGlobal: quantidadeAta * 2,
    tetoIndividualOrgao: limiteOrgaoCarona,
    totalQuantidadeAceita: quantidadeAutorizada,
    aceitaProprioOrgao: 0,
    saldoIndividualRestante: limiteOrgaoCarona,
    totalQuantidadeSolicitadaPendente: 0,
    totalQuantidadeSolicitadaGeral: 0,
    quantidadeSolicitadaCompleta: false,
    quantidadeAceitaCompleta: false,
    situacaoCompleta: false,
    disponivelParaOrgao: saldoDisponivelOrgao,
    disponivelConsiderandoPendentes: saldoDisponivelOrgao,
    limiteQueRestringe: saldoGlobalRestante <= limiteOrgaoCarona ? 'global' : 'individual',
  };
}
