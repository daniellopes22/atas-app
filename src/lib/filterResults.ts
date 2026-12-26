/**
 * @module lib/filterResults
 * Filtros aplicados sobre os resultados carregados (aceite, remanescente, vigência, vencimento).
 */
import { ARPItem } from '@/types';
import { daysUntil } from '@/lib/referenceDate';
import { itemSelectionKey } from '@/lib/itemSelection';

export interface ResultFilters {
  text: string;
  onlyAcceptsAdhesion: boolean;
  onlyAvailable: boolean;
  over60Days: boolean;
  minDays?: 0 | 30 | 60 | 90;
  maxDays?: 0 | 30 | 60 | 90;
  sort: 'price' | 'price-desc' | 'quantity' | 'quantity-asc' | 'balance' | 'balance-asc' | 'validity' | 'validity-asc';
}

export const initialResultFilters: ResultFilters = {
  text: '', onlyAcceptsAdhesion: true, onlyAvailable: false, over60Days: false, sort: 'price',
};

/** Chaves de itens cuja consulta de aceite/saldo ainda está em andamento. */
export type PendingBalanceKeys = ReadonlySet<string>;

export function filterResults(items: ARPItem[], filters: ResultFilters, referenceDate: string, pendingBalanceKeys?: PendingBalanceKeys): ARPItem[] {
  const search = filters.text.trim().toLocaleLowerCase('pt-BR');
  const result = items.filter(item => {
    // Item ainda em consulta fica visível como "consultando…": não some sem
    // explicação e não é tratado como permissão nem como saldo zero.
    const pending = !item.saldoAdesao && (pendingBalanceKeys?.has(itemSelectionKey(item)) ?? false);
    if (filters.onlyAcceptsAdhesion && !pending && item.saldoAdesao?.aceitaAdesao !== true) return false;
    if (filters.onlyAvailable && !pending && !(item.saldoAdesao && item.saldoAdesao.aceitaAdesao !== false && item.saldoAdesao.statusValidacao !== 'fallback_teto_legal' && item.saldoAdesao.quantidadeAceitaCompleta !== false && item.saldoAdesao.saldoDisponivelOrgao > 0)) return false;
    const minimumDays = filters.minDays || (filters.over60Days ? 60 : 0);
    if (minimumDays > 0) {
      const days = daysUntil(item.dataVigenciaFinal, referenceDate);
      if (days === null || days <= minimumDays) return false;
    }
    if (filters.maxDays) {
      const days = daysUntil(item.dataVigenciaFinal, referenceDate);
      if (days === null || days < 0 || days > filters.maxDays) return false;
    }
    return !search || [item.marcaModelo, item.orgaoNome, item.uasg].some(value =>
      (value || '').toLocaleLowerCase('pt-BR').includes(search));
  });
  return result.sort((a, b) => {
    if (filters.sort === 'price' || filters.sort === 'price-desc') return (a.valorUnitarioAta - b.valorUnitarioAta) * (filters.sort === 'price' ? 1 : -1);
    if (filters.sort === 'quantity' || filters.sort === 'quantity-asc') return (a.quantidadeAta - b.quantidadeAta) * (filters.sort === 'quantity-asc' ? 1 : -1);
    if (filters.sort === 'validity' || filters.sort === 'validity-asc') {
      if (!a.dataVigenciaFinal) return b.dataVigenciaFinal ? 1 : 0;
      if (!b.dataVigenciaFinal) return -1;
      return a.dataVigenciaFinal.localeCompare(b.dataVigenciaFinal) * (filters.sort === 'validity-asc' ? 1 : -1);
    }
    const first = a.saldoAdesao?.saldoDisponivelOrgao;
    const second = b.saldoAdesao?.saldoDisponivelOrgao;
    if (first === undefined) return second === undefined ? 0 : 1;
    if (second === undefined) return -1;
    return (first - second) * (filters.sort === 'balance-asc' ? 1 : -1);
  });
}
