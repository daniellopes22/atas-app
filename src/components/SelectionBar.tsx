/**
 * @module components/SelectionBar
 * Barra fixa da seleção: quantidade sempre visível, total estimado a partir
 * das quantidades desejadas informadas, comparação lado a lado e atalhos
 * para exportar/limpar. Saldo só aparece quando já foi consultado.
 */
'use client';

import { useState } from 'react';
import type { ARPItem } from '@/types';
import { itemSelectionKey } from '@/lib/itemSelection';
import { urgenciaVigencia } from '@/lib/vigenciaUrgencia';
import { GitCompareArrows, Trash2, X } from 'lucide-react';

const currency = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function SelectionBar({ items, referenceDate, onClear }: {
  items: ARPItem[];
  referenceDate: string | null;
  onClear: () => void;
}) {
  const [comparing, setComparing] = useState(false);
  if (items.length === 0) return null;

  const withQuantity = items.filter(item => item.quantidadeDesejadaAdesao !== undefined);
  const estimatedTotal = withQuantity.reduce((sum, item) => sum + (item.quantidadeDesejadaAdesao || 0) * item.valorUnitarioAta, 0);

  const rows: Array<{ label: string; value: (item: ARPItem) => string }> = [
    { label: 'Preço unitário da ata', value: item => currency(item.valorUnitarioAta) },
    { label: 'Marca/modelo', value: item => item.marcaModelo || 'Não confirmada' },
    {
      label: 'Quantitativo remanescente',
      value: item => item.saldoAdesao && item.saldoAdesao.statusValidacao !== 'fallback_teto_legal' && item.saldoAdesao.quantidadeAceitaCompleta !== false
        ? String(item.saldoAdesao.saldoDisponivelOrgao)
        : 'Não confirmado',
    },
    { label: 'Permite adesão', value: item => item.saldoAdesao?.aceitaAdesao === true ? 'Sim' : item.saldoAdesao?.aceitaAdesao === false ? 'Não' : 'Não confirmado' },
    { label: 'Vigência', value: item => referenceDate ? urgenciaVigencia(item.dataVigenciaFinal, referenceDate).rotulo : (item.dataVigenciaFinal || 'Não informada') },
    { label: 'Órgão gerenciador', value: item => item.orgaoNome || item.uasg || 'Não informado' },
    { label: 'Fornecedor', value: item => item.nomeRazaoSocialFornecedor || 'Não informado' },
  ];

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-blue-200 bg-white/95 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur">
      {comparing && (
        <div className="mx-auto max-h-[55vh] max-w-7xl overflow-auto px-4 py-3" role="region" aria-label="Comparação dos itens selecionados">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Comparar itens selecionados</h2>
            <button type="button" onClick={() => setComparing(false)} aria-label="Fechar comparação" className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr>
                <th className="border-b border-slate-200 px-3 py-2 text-slate-500">Critério</th>
                {items.map(item => (
                  <th key={itemSelectionKey(item)} className="max-w-xs border-b border-slate-200 px-3 py-2 font-medium text-slate-900">
                    <span className="line-clamp-2" title={item.descricaoItem}>{item.descricaoItem || 'Descrição não informada'}</span>
                    <span className="text-xs font-normal text-slate-500">Ata {item.numeroAta || '—'} · item {item.numeroItem || '—'}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.label} className="odd:bg-white even:bg-slate-50">
                  <th className="border-b border-slate-100 px-3 py-2 font-medium text-slate-600">{row.label}</th>
                  {items.map(item => (
                    <td key={itemSelectionKey(item)} className="border-b border-slate-100 px-3 py-2 tabular-nums text-slate-900">{row.value(item)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
        <p role="status" className="text-sm font-medium text-slate-800">
          {items.length} item(ns) na seleção
          {withQuantity.length > 0 && <> · total estimado {currency(estimatedTotal)} <span className="font-normal text-slate-500">({withQuantity.length} com quantidade informada)</span></>}
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={() => setComparing(value => !value)} aria-expanded={comparing} disabled={items.length < 2} className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
            <GitCompareArrows className="h-4 w-4" aria-hidden="true" /> Comparar
          </button>
          <a href="#exportar" className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-medium text-white hover:bg-blue-900">Exportar seleção</a>
          <button type="button" onClick={onClear} className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Limpar
          </button>
        </div>
      </div>
    </div>
  );
}
