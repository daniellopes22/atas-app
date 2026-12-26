/**
 * @fileoverview Tabela plana de resultados ARP com ordenação, filtro rápido e seleção múltipla.
 *
 * @module components/ResultsTable
 */
'use client';

import React from 'react';
import { AdhesionBadge } from './AdhesionBadge';
import { useState, useMemo } from 'react';
import { ARPItem, SheetType, SelectedItems } from '@/types';
import { convertToPncpAtaLink, enrichWithPncpLinks } from '@/lib/links';
import { itemSelectionKey } from '@/lib/itemSelection';
import { urgenciaVigencia } from '@/lib/vigenciaUrgencia';
import { ChevronDown, ChevronUp } from 'lucide-react';

/** Propriedades de {@link ResultsTable} */
interface ResultsTableProps {
  /** Itens retornados pela busca */
  items: ARPItem[];
  selectedItems: SelectedItems;
  /** Callback acionado sempre que o mapa de seleção muda */
  onSelectionChange: (selected: SelectedItems) => void;
  /** Tipo de aba selecionado (influencia preview de colunas) */
  sheetType: SheetType;
  /** Abre o drawer lateral com detalhes completos e saldo do item */
  onOpenDetails: (item: ARPItem) => void;
  balanceStatus: Record<string, 'loading' | 'done' | 'error'>;
  brandStatus: Record<string, 'loading' | 'done' | 'none' | 'ambiguous' | 'error'>;
  referenceDate: string;
}

/**
 * Renderiza os itens encontrados em formato tabular com busca instantânea, ordenação por coluna e checkboxes.
 *
 * @param {ResultsTableProps} props
 * @returns {JSX.Element}
 */
export default function ResultsTable({ items, selectedItems, onSelectionChange, sheetType, onOpenDetails, balanceStatus, brandStatus, referenceDate }: ResultsTableProps) {
  const [sortConfig, setSortConfig] = useState<{ key: keyof ARPItem; direction: 'asc' | 'desc' } | null>(null);

  const handleSelectAll = (checked: boolean) => {
    const newSelected: SelectedItems = { ...selectedItems };
    items.forEach(item => { newSelected[itemSelectionKey(item)] = checked; });
    onSelectionChange(newSelected);
  };

  const handleRowSelect = (key: string, checked: boolean) => {
    const newSelected = { ...selectedItems, [key]: checked };
    onSelectionChange(newSelected);
  };

  const handleSort = (key: keyof ARPItem) => {
    setSortConfig(prev => ({
      key,
      direction: prev?.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const sortedItems = useMemo(() => {
    if (!sortConfig) return items;
    return [...items].sort((a, b) => {
      const aVal = a[sortConfig.key];
      const bVal = b[sortConfig.key];
      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return sortConfig.direction === 'asc' ? 1 : -1;
      if (bVal == null) return sortConfig.direction === 'asc' ? -1 : 1;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sortConfig.direction === 'asc' ? aVal - bVal : bVal - aVal;
      }
      const cmp = String(aVal).localeCompare(String(bVal), 'pt-BR');
      return sortConfig.direction === 'asc' ? cmp : -cmp;
    });
  }, [items, sortConfig]);

  const selectedCount = items.filter(item => selectedItems[itemSelectionKey(item)]).length;
  const allSelected = items.length > 0 && selectedCount === items.length;

  interface TableColumn {
    key: keyof ARPItem;
    label: string;
    format?: (value: ARPItem[keyof ARPItem]) => string;
  }

  const formatCurrency = (v: ARPItem[keyof ARPItem]) =>
    v == null ? 'Não informado' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const formatDateOnly = (v: ARPItem[keyof ARPItem]) => String(v ?? '').split('T')[0];

  const columns: TableColumn[] = sheetType === 'consumo' ? [
        { key: 'descricaoItem', label: 'Material' },
        { key: 'codigoCatmat', label: 'CATMAT' },
        { key: 'marcaModelo', label: 'Marca/Modelo' },
        { key: 'valorUnitarioEstimado', label: 'Vl. Unit. Est.', format: formatCurrency },
        { key: 'valorUnitarioAta', label: 'Vl. Unit. Ata', format: formatCurrency },
        { key: 'quantidadeAta', label: 'Qtd. Ata' },
        { key: 'dataVigenciaFinal', label: 'Validade', format: formatDateOnly },
        { key: 'uasg', label: 'UASG' },
        { key: 'numeroCompra', label: 'Pregão' },
        { key: 'numeroAta', label: 'Nº Ata' },
        { key: 'numeroItemAta', label: 'Item' },
  ] : sheetType === 'permanente' ? [
        { key: 'numeroControlePncpAta', label: 'ID Ata PNCP' },
        { key: 'descricaoItem', label: 'Material' },
        { key: 'marcaModelo', label: 'Marca/Modelo' },
        { key: 'quantidadeAta', label: 'Qtd. Ata' },
        { key: 'valorUnitarioAta', label: 'Vl. Unit.', format: formatCurrency },
        { key: 'dataVigenciaFinal', label: 'Validade', format: formatDateOnly },
        { key: 'uasg', label: 'UASG (Órgão)' },
        { key: 'numeroCompra', label: 'Pregão' },
        { key: 'numeroAta', label: 'Nº Ata' },
        { key: 'numeroItemAta', label: 'Item' },
  ] : [
        { key: 'descricaoItem', label: 'Material' },
        { key: 'marcaModelo', label: 'Marca/Modelo' },
        { key: 'quantidadeAta', label: 'Qtd. Ata' },
        { key: 'valorUnitarioAta', label: 'Vl. Unit.', format: formatCurrency },
        { key: 'dataVigenciaFinal', label: 'Validade', format: formatDateOnly },
        { key: 'uasg', label: 'UASG' },
        { key: 'numeroCompra', label: 'Pregão' },
        { key: 'numeroAta', label: 'Nº Ata' },
        { key: 'numeroItemAta', label: 'Item' },
  ];

  const getStatusBadge = (item: ARPItem) => (
    <AdhesionBadge item={item} state={balanceStatus[itemSelectionKey(item)]} />
  );

  const getRegularityBadge = (item: ARPItem) => {
    const cnpj = item.niFornecedor || '';
    if (!cnpj) {
      return <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full text-xs">—</span>;
    }
    return <span className="px-2 py-0.5 bg-gray-100 text-gray-700 rounded-full text-xs">Não verificada</span>;
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="select-all"
            ref={element => { if (element) element.indeterminate = selectedCount > 0 && !allSelected; }}
            checked={allSelected}
            onChange={(e) => handleSelectAll(e.target.checked)}
            className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
          />
          <label htmlFor="select-all" className="cursor-pointer text-sm font-medium text-slate-700">
            Selecionar todos ({items.length})
          </label>
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <span>{selectedCount} item(s) selecionado(s)</span>
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-blue-900">
            {sheetType === 'consumo' ? 'Mat. Consumo' : sheetType === 'permanente' ? 'Mat. Permanente' : 'Contratos'}
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="w-12 px-3 py-2 text-center" aria-label="Seleção do item" />
              {columns.map(col => (
                <th
                  key={col.key}
                  aria-sort={sortConfig?.key === col.key ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-600"
                >
                  <button type="button" onClick={() => handleSort(col.key as keyof ARPItem)} className="flex items-center gap-1 uppercase hover:text-slate-900">
                    {col.label}
                    {sortConfig?.key === col.key && (
                      sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </th>
              ))}
              <th className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">Status</th>
              <th className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">Regularidade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedItems.map((item, index) => {
              const itemKey = itemSelectionKey(item);
              const isSelected = Boolean(selectedItems[itemKey]);
              const linkAta = convertToPncpAtaLink(item.numeroControlePncpAta);
              const urgencia = urgenciaVigencia(item.dataVigenciaFinal, referenceDate);

              return (
                <React.Fragment key={itemKey}>
                  <tr
                    tabIndex={0}
                    aria-selected={isSelected}
                    aria-label={`Item ${item.numeroItemAta} da ata ${item.numeroAta}. Pressione Enter para ${isSelected ? 'remover da' : 'adicionar à'} seleção.`}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleRowSelect(itemKey, !isSelected); }
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        const rows = Array.from(e.currentTarget.closest('tbody')?.querySelectorAll<HTMLElement>('tr[tabindex="0"]') || []);
                        const next = rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)];
                        next?.focus();
                      }
                    }}
                    className={`${isSelected ? 'bg-blue-50' : index % 2 === 0 ? 'bg-white' : 'bg-slate-50'} transition-colors hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-800`}
                    onClick={(e) => {
                      const target = e.target as HTMLElement;
                      if (target.closest('input, a, button') || window.getSelection()?.toString()) return;
                      handleRowSelect(itemKey, !isSelected);
                    }}
                  >
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar item ${item.numeroItemAta} da ata ${item.numeroAta}`}
                        checked={isSelected}
                        onChange={(e) => {
                          e.stopPropagation();
                          handleRowSelect(itemKey, e.target.checked);
                        }}
                        className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                      />
                    </td>
                    {columns.map(col => (
                      <td key={col.key} className="px-3 py-3 text-sm tabular-nums text-slate-900">
                        {col.key === 'numeroControlePncpAta' ? (
                          <a
                            href={linkAta}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-xs text-blue-800 hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {item.numeroControlePncpAta}
                          </a>
                        ) : col.key === 'descricaoItem' ? (
                          <div>
                            <div className="font-medium line-clamp-2 max-w-xs" title={item.descricaoItem}>
                              {item.descricaoItem || 'Descrição não informada'}
                            </div>
                            {item.marcaModelo && (
                              <div className="max-w-xs truncate text-xs text-slate-500" title={item.marcaModelo}>
                                {item.marcaModelo}
                              </div>
                            )}
                            <button onClick={(event) => { event.stopPropagation(); onOpenDetails(item); }} className="mt-1 text-xs font-semibold text-blue-800 hover:underline">Ver especificações completas</button>
                            <span className="mt-1 flex flex-wrap gap-x-2 text-xs">
                              {enrichWithPncpLinks(item).linkAtaPncp && <a href={enrichWithPncpLinks(item).linkAtaPncp} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()} className="font-medium text-blue-700 hover:underline">Ata no PNCP</a>}
                              {enrichWithPncpLinks(item).linkEditalPncp && <a href={enrichWithPncpLinks(item).linkEditalPncp} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()} className="font-medium text-blue-700 hover:underline">Compra/edital no PNCP</a>}
                              {enrichWithPncpLinks(item).linkPropostaItem && <a href={enrichWithPncpLinks(item).linkPropostaItem} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()} className="font-medium text-blue-700 hover:underline">Proposta no Comprasnet</a>}
                            </span>
                          </div>
                        ) : col.key === 'dataVigenciaFinal' ? (
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${urgencia.classes}`}>{urgencia.rotulo}</span>
                        ) : col.key === 'numeroItemAta' && !item.numeroItem ? (
                          'Não informado'
                        ) : col.key === 'marcaModelo' && !item.marcaModelo ? (
                          brandStatus[itemKey] === 'loading' ? 'Consultando...' : 'Não confirmada'
                        ) : col.format ? (
                          col.format(item[col.key])
                        ) : (
                          String(item[col.key] ?? '-')
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-sm">
                      {getStatusBadge(item)}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {getRegularityBadge(item)}
                    </td>
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {items.length === 0 && (
        <div className="p-8 text-center text-slate-500">
          Nenhum resultado encontrado. Ajuste os filtros e tente novamente.
        </div>
      )}
    </div>
  );
}