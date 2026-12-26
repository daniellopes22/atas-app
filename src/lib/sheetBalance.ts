/**
 * @module lib/sheetBalance
 * Fórmulas e valores de saldo gravados nas planilhas.
 */
import type { ARPItem } from '@/types';

export const balanceHeaders = [
  'Qtd. Caronas Solicitada',
  'Qtd. Caronas Aceita',
  'Saldo Legal Disponível (Lei 14.133/2021)',
  'Saldo Global Informado pelo Portal',
  'Validação do Saldo',
  'Status Regularidade/SICAF',
  'Qtd. Desejada pelo seu Órgão',
];

export function balanceValues(item: ARPItem): Array<string | number> {
  const saldo = item.saldoAdesao;
  const validado = saldo?.statusValidacao === 'validado_sem_adesoes' || saldo?.statusValidacao === 'validado_oficial';
  return [
    !saldo ? 'Não consultado' : validado && saldo.quantidadeSolicitadaCompleta ? saldo.totalQuantidadeSolicitadaGeral ?? 0 : 'Não informado pelo Portal',
    !saldo ? 'Não consultado' : validado && saldo.quantidadeAceitaCompleta !== false ? saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada ?? 0 : 'Não confirmado',
    !saldo ? 'Não calculado' : !validado || saldo.quantidadeAceitaCompleta === false
      ? 'Não confirmado' : saldo.saldoDisponivelOrgao ?? saldo.disponivelParaOrgao ?? 'Não calculado',
    saldo?.saldoGlobalInformadoPortal ?? 'Não informado',
    !saldo ? 'Não consultado' :
      saldo.aceitaAdesao === false ? 'Não permite adesão (Portal)' :
      !validado ? 'Estimativa legal — não confirmada' :
        saldo.quantidadeAceitaCompleta === false ? 'Consulta incompleta — saldo não confirmado' :
          saldo.statusValidacao === 'validado_sem_adesoes'
            ? saldo.uasgProprioOrgao ? 'Consulta concluída — sem adesões' : 'Sem adesões; UASG própria não informada'
            : saldo.uasgProprioOrgao ? 'Consulta oficial concluída' : 'Consulta oficial; UASG própria não informada',
    item.situacaoSicaf ? `SICAF informado na ata: ${item.situacaoSicaf}; regularidade atual não verificada` : 'Regularidade não verificada',
    item.quantidadeDesejadaAdesao ?? '',
  ];
}
