/**
 * @fileoverview Visualização em acordeão agrupada por Ata de Registro de Preços.
 *
 * @module components/AtaGroupedResults
 */
'use client';

import { useState } from 'react';
import { ARPItem, SelectedItems } from '@/types';
import { convertToPncpAtaLink } from '@/lib/links';
import { itemSelectionKey } from '@/lib/itemSelection';
import { daysUntil } from '@/lib/referenceDate';
import { ChevronDown, ChevronUp, Clock, XCircle, AlertCircle } from 'lucide-react';

/** Propriedades de {@link AtaGroupedResults} */
interface AtaGroupedResultsProps {
  /** Lista de itens ARP a agrupar por `numeroControlePncpAta` */
  items: ARPItem[];
  /** Mapa controlado de itens marcados para exportação */
  selectedItems: SelectedItems;
  /** Atualiza o mapa de seleção ao marcar/desmarcar um item ou toda a Ata */
  onSelectionChange: (selected: SelectedItems) => void;
  /** Abre o drawer lateral de detalhes do item selecionado */
  onOpenDetails: (item: ARPItem) => void;
  balanceStatus: Record<string, 'loading' | 'done' | 'error'>;
  brandStatus: Record<string, 'loading' | 'done' | 'none' | 'ambiguous' | 'error'>;
  referenceDate: string;
}

/**
 * Agrupa itens por identificador da Ata (`numeroControlePncpAta` ou `numeroAtaRegistroPreco`).
 *
 * @param {ARPItem[]} items
 * @returns {Map<string, ARPItem[]>}
 */
function groupByAta(items: ARPItem[]) {
  const groups = new Map<string, ARPItem[]>();
  for (const item of items) {
    const key = item.numeroControlePncpAta || item.numeroAtaRegistroPreco;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return groups;
}

/**
 * Renderiza o badge semafórico de vigência/saldo do item (`Vencida`, `Esgotada`, `Saldo Reduzido`, `Disponível`).
 */
function statusBadge(item: ARPItem, referenceDate: string, state?: 'loading' | 'done' | 'error') {
  const days = daysUntil(item.dataVigenciaFinal, referenceDate);
  const vencido = days !== null && days < 0;
  const saldo = item.saldoAdesao;
  if (vencido) return <span className="flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-800"><XCircle className="w-3 h-3" /> Vencida</span>;
  if (saldo?.statusValidacao === 'fallback_teto_legal' || saldo?.quantidadeAceitaCompleta === false) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Saldo não confirmado; revalidar</span>;
  if (saldo?.indicador === 'esgotado') return <span className="flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-800"><AlertCircle className="w-3 h-3" /> Esgotada</span>;
  if (saldo?.indicador === 'reduzido') return <span className="flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900"><Clock className="w-3 h-3" /> Saldo Reduzido</span>;
  if (saldo?.indicador === 'disponivel') return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-900">Saldo estimado: {saldo.saldoDisponivelOrgao}</span>;
  return <span className="px-2 py-0.5 bg-gray-100 text-gray-700 rounded-full text-xs">{state === 'loading' ? 'Consultando saldo...' : 'Saldo não confirmado'}</span>;
}

/**
 * Renderiza o badge de regularidade do fornecedor.
 */
function regularityBadge(item: ARPItem) {
  const cnpj = item.niFornecedor || '';
  if (!cnpj) {
    return <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full text-xs">—</span>;
  }
  return <span className="px-2 py-0.5 bg-gray-100 text-gray-700 rounded-full text-xs">Não verificada</span>;
}

/**
 * Exibe resultados agrupados por Ata com seleção em lote por Ata e expansão sob demanda.
 *
 * @param {AtaGroupedResultsProps} props
 * @returns {JSX.Element}
 */
export default function AtaGroupedResults({ items, selectedItems, onSelectionChange, onOpenDetails, balanceStatus, brandStatus, referenceDate }: AtaGroupedResultsProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const groups = groupByAta(items);

  const toggleAta = (key: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const isAtaExpanded = (key: string) => expanded.has(key);

  const selectAllInAta = (key: string, checked: boolean) => {
    const ataItems = groups.get(key) || [];
    const next = { ...selectedItems };
    for (const item of ataItems) next[itemSelectionKey(item)] = checked;
    onSelectionChange(next);
  };

  const toggleItem = (key: string, itemKey: string, checked: boolean) => {
    const next = { ...selectedItems, [itemKey]: checked };
    onSelectionChange(next);
  };

  const ataSelectedCount = (key: string) => {
    const ataItems = groups.get(key) || [];
    return ataItems.filter(i => selectedItems[itemSelectionKey(i)]).length;
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Resultados agrupados por Ata</h2>
        <span className="text-xs text-slate-500 tabular-nums">{groups.size} ata(s) · {items.length} item(ns)</span>
      </div>
      <div className="divide-y divide-slate-100">
        {Array.from(groups.entries()).map(([key, ataItems]) => {
          const first = ataItems[0];
          const linkAta = convertToPncpAtaLink(first.numeroControlePncpAta);
          const isExpanded = isAtaExpanded(key);
          const count = ataItems.length;
          const selectedCount = ataSelectedCount(key);
          const allSelected = selectedCount === count && count > 0;

          return (
            <div key={key} className="border-b border-slate-100 last:border-0">
              <div
                className="flex w-full items-center justify-between bg-slate-50 px-4 py-3 transition-colors hover:bg-blue-50"
              >
                <button type="button" onClick={() => toggleAta(key)} aria-expanded={isExpanded} className="flex items-center gap-3 text-left">
                  <div className="h-8 w-1.5 rounded-full bg-blue-800" />
                  <div className="flex-1 min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900" title={first.numeroAtaRegistroPreco}>
                      Ata {first.numeroAtaRegistroPreco || 'não informada'} · Item {first.numeroItem || 'não informado'}
                    </p>
                    <p className="truncate text-xs text-slate-600" title={first.nomeUnidadeGerenciadora}>
                      {first.nomeUnidadeGerenciadora} · {first.nomeModalidadeCompra}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-slate-700 tabular-nums">{count} itens</span>
                    {isExpanded ? <ChevronUp className="h-4 w-4 text-slate-500" /> : <ChevronDown className="h-4 w-4 text-slate-500" />}
                  </div>
                </button>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 cursor-pointer text-sm">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) => selectAllInAta(key, e.target.checked)}
                      className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                    <span className="text-slate-600">{selectedCount > 0 ? `${selectedCount} selecionado(s)` : 'Selecionar todos'}</span>
                  </label>
                  {ataItems.length === 1 && statusBadge(first, referenceDate, balanceStatus[itemSelectionKey(first)])}
                  {linkAta && <a href={linkAta} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-800 hover:underline" title="Abrir Ata no PNCP">PNCP ↗</a>}
                </div>
              </div>

              {isExpanded && (
                <div className="bg-white px-4 py-2">
                  <table className="w-full text-sm divide-y divide-gray-100">
                    <thead>
                      <tr className="bg-slate-50">
                        <th className="w-10 px-3 py-2 text-center"></th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">Item</th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">PDM/CATMAT</th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">Descrição</th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">Qtd.</th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">Validade</th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">Valor Unit.</th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">Status</th>
                        <th className="px-3 py-3 text-left text-xs font-semibold text-slate-600">Regularidade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ataItems.map((item) => {
                        const itemKey = itemSelectionKey(item);
                        const isSelected = selectedItems[itemKey];
                        const daysLeft = daysUntil(item.dataVigenciaFinal, referenceDate);
                        return (
                          <tr key={itemKey} className={`${isSelected ? 'bg-blue-50' : ''} hover:bg-slate-50`}>
                            <td className="px-3 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => toggleItem(key, itemKey, e.target.checked)}
                                className="h-5 w-5 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                              />
                            </td>
                            <td className="px-3 py-2 font-mono text-xs">{item.numeroItem ? item.numeroItemAta : 'Não informado'}</td>
                            <td className="px-3 py-2 font-mono text-xs">{item.codigoPdmStr}</td>
                            <td className="px-3 py-2">
                              <div className="line-clamp-2 font-medium text-slate-900" title={item.descricaoItem}>
                                {item.descricaoItem || 'Descrição não informada'}
                              </div>
                              <button type="button" onClick={() => onOpenDetails(item)} className="mt-1 text-xs font-semibold text-blue-800 hover:underline">Ver especificações completas</button>
                              <div className="truncate text-xs text-slate-500" title={item.marcaModelo}>{item.marcaModelo || (brandStatus[itemKey] === 'loading' ? 'Consultando marca...' : 'Marca não confirmada')}</div>
                            </td>
                            <td className="px-3 py-2 text-xs tabular-nums">{item.quantidadeAta}</td>
                            <td className="px-3 py-2 text-xs tabular-nums">
                              <span className={`font-medium tabular-nums ${daysLeft === null ? 'text-slate-700' : daysLeft > 90 ? 'text-emerald-700' : daysLeft >= 30 ? 'text-amber-700' : 'text-rose-700'}`}>
                                {daysLeft === null ? 'Não informada' : daysLeft < 0 ? 'Vencida' : `${daysLeft} dias`}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-xs">
                              {item.valorUnitarioAta.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                            </td>
                            <td className="px-3 py-2">{statusBadge(item, referenceDate, balanceStatus[itemKey])}</td>
                            <td className="px-3 py-2">{regularityBadge(item)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
