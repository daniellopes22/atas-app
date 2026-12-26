/**
 * @module lib/saldoAdesao
 * Cálculo do saldo para adesão (50% por órgão, 200% no total) e classificação das adesões.
 */
import type { SaldoAdesao } from '@/types';

type AdesaoRaw = Record<string, unknown>;

function texto(record: AdesaoRaw, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' || typeof value === 'number') {
      const normalized = String(value).trim();
      if (normalized) return normalized;
    }
  }
  return '';
}

function quantidade(record: AdesaoRaw, keys: string[]): { valor: number; informado: boolean } {
  for (const key of keys) {
    const value = record[key];
    if ((typeof value === 'number' || typeof value === 'string') && !(typeof value === 'string' && !value.trim())) {
      const parsed = typeof value === 'string' && value.includes(',')
        ? Number(value.trim().replace(/\./g, '').replace(',', '.'))
        : Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) return { valor: parsed, informado: true };
    }
  }
  return { valor: 0, informado: false };
}

function normalizarUasg(value: string): string {
  return value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

function atualizarIndicador(saldo: SaldoAdesao): SaldoAdesao['indicador'] {
  if (saldo.saldoDisponivelOrgao <= 0) return 'esgotado';
  return saldo.saldoDisponivelOrgao <= saldo.limiteOrgaoCarona * 0.2 ? 'reduzido' : 'disponivel';
}

export function calcularSaldoAdesaoItem(
  quantidadeRegistrada: number,
  adesoesRaw: unknown[],
  uasgProprioOrgao?: string,
  maximoAdesao?: number,
): SaldoAdesao {
  if (!Number.isFinite(quantidadeRegistrada) || quantidadeRegistrada < 0) throw new RangeError('Quantidade registrada inválida.');
  const registrada = quantidadeRegistrada;
  // maximoAdesao da fonte é a quantidade máxima total de adesões do item;
  // quando informado, ele limita o teto global de 200%.
  const tetoGlobal = maximoAdesao && Number.isFinite(maximoAdesao) && maximoAdesao > 0
    ? Math.min(registrada * 2, maximoAdesao)
    : registrada * 2;
  const tetoIndividualOrgao = Math.floor(registrada * 0.5);
  let totalQuantidadeAceita = 0;
  let aceitaProprioOrgao = 0;
  let totalQuantidadeSolicitadaPendente = 0;
  let totalQuantidadeSolicitadaGeral = 0;
  let quantidadeSolicitadaCompleta = true;
  let quantidadeAceitaCompleta = true;
  let situacaoCompleta = true;

  const adesoes = adesoesRaw.map((value) => {
    const record = value && typeof value === 'object' ? value as AdesaoRaw : {};
    const solicitada = quantidade(record, ['quantidadeSolicitada', 'quantidadePedida', 'quantidade']);
    const aceita = quantidade(record, ['quantidadeAceita', 'quantidadeAutorizada', 'quantidadeAprovada', 'quantidadeConfirmada', 'quantidadeAprovadaAdesao']);
    const situacaoOriginal = texto(record, ['situacaoAdesao', 'situacao', 'status']);
    const situacaoNormalizada = situacaoOriginal
      .toLocaleLowerCase('pt-BR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const unidade = texto(record, ['codigoUnidadeNaoParticipante', 'uasgNaoParticipante', 'codigoUasgNaoParticipante', 'unidadeNaoParticipanteUasg']);
    const recusada = [
      'recusad', 'negad', 'cancelad', 'indeferid',
      'nao autoriz', 'nao aceit', 'nao aprovad', 'nao confirmad',
    ].some(term => situacaoNormalizada.includes(term));
    const pendenteExplicita = [
      'aguardando', 'em analise', 'pendente', 'em tramitacao', 'em avaliacao',
    ].some(term => situacaoNormalizada.includes(term));
    const aprovada = !recusada && !pendenteExplicita && (
      ['autoriz', 'aceit', 'aprovad', 'confirmad'].some(term => situacaoNormalizada.includes(term)) ||
      aceita.valor > 0
    );
    const pendente = !recusada && !aprovada && Boolean(situacaoOriginal);

    if (!recusada) {
      if (!situacaoOriginal) situacaoCompleta = false;
      totalQuantidadeSolicitadaGeral += solicitada.valor;
      if (!solicitada.informado) quantidadeSolicitadaCompleta = false;
      if (aprovada) {
        totalQuantidadeAceita += aceita.valor;
        if (!aceita.informado) quantidadeAceitaCompleta = false;
        if (uasgProprioOrgao && unidade && normalizarUasg(unidade) === normalizarUasg(uasgProprioOrgao)) {
          aceitaProprioOrgao += aceita.valor;
        }
      } else if (pendente) {
        totalQuantidadeSolicitadaPendente += solicitada.valor;
        if (!solicitada.informado) quantidadeSolicitadaCompleta = false;
      } else {
        if (!aceita.informado) quantidadeAceitaCompleta = false;
        situacaoCompleta = false;
      }
    }

    return {
      unidadeNaoParticipante: texto(record, ['unidadeNaoParticipante', 'nomeUnidadeNaoParticipante']) || null,
      uasgNaoParticipante: unidade || null,
      situacao: recusada ? 'recusada/cancelada' : aprovada ? (situacaoOriginal || 'aprovada') : situacaoOriginal || 'não informada',
      dataAprovacaoAnalise: texto(record, ['dataAprovacaoAnalise']) || null,
      quantidadeSolicitada: solicitada.valor,
      quantidadeSolicitadaInformada: solicitada.informado,
      quantidadeAceita: aceita.valor,
      quantidadeAceitaInformada: aceita.informado,
    };
  });

  const saldoGlobalRestante = Math.max(0, tetoGlobal - totalQuantidadeAceita);
  const saldoIndividualRestante = Math.max(0, tetoIndividualOrgao - aceitaProprioOrgao);
  const disponivelParaOrgao = Math.min(saldoGlobalRestante, saldoIndividualRestante);
  const disponivelConsiderandoPendentes = Math.max(
    0,
    Math.min(tetoGlobal - (totalQuantidadeAceita + totalQuantidadeSolicitadaPendente), saldoIndividualRestante),
  );
  const result: SaldoAdesao = {
    quantidadeHomologada: registrada,
    limiteOrgaoCarona: tetoIndividualOrgao,
    quantidadeAutorizada: totalQuantidadeAceita,
    saldoGlobalRestante,
    saldoDisponivelOrgao: disponivelParaOrgao,
    indicador: 'disponivel',
    fonte: 'estimativa',
    statusValidacao: 'fallback_teto_legal',
    tetoGlobal,
    tetoIndividualOrgao,
    totalQuantidadeAceita,
    aceitaProprioOrgao,
    saldoIndividualRestante,
    totalQuantidadeSolicitadaPendente,
    totalQuantidadeSolicitadaGeral,
    quantidadeSolicitadaCompleta,
    quantidadeAceitaCompleta,
    situacaoCompleta,
    disponivelParaOrgao,
    disponivelConsiderandoPendentes,
    limiteQueRestringe: saldoGlobalRestante <= saldoIndividualRestante ? 'global' : 'individual',
    adesoes,
  };
  result.indicador = atualizarIndicador(result);
  return result;
}
