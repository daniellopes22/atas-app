'use client';

import { ResultFilters } from '@/lib/filterResults';

interface FilterPillsProps {
  filters: ResultFilters;
  onChange: (filters: ResultFilters) => void;
}

export function FilterPills({ filters, onChange }: FilterPillsProps) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <label className="text-sm font-medium text-slate-700">
        Ordenar por
        <select value={filters.sort} onChange={event => onChange({ ...filters, sort: event.target.value as ResultFilters['sort'] })} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:ring-2 focus:ring-blue-800">
          <option value="price">Menor preço unitário</option>
          <option value="price-desc">Maior preço unitário</option>
          <option value="quantity">Maior quantidade da ata</option>
          <option value="quantity-asc">Menor quantidade da ata</option>
          <option value="balance">Maior saldo consultado</option>
          <option value="balance-asc">Menor saldo consultado</option>
          <option value="validity">Maior prazo de validade</option>
          <option value="validity-asc">Menor prazo de validade</option>
        </select>
      </label>
      <label className="text-sm font-medium text-slate-700">
        Filtrar por marca ou órgão
        <input value={filters.text} onChange={event => onChange({ ...filters, text: event.target.value })} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:ring-2 focus:ring-blue-800" />
        <span className="mt-1 block text-xs text-slate-500">Apenas itens da página com marca identificada ou órgão correspondente.</span>
      </label>
      <button type="button" aria-pressed={filters.onlyAcceptsAdhesion} onClick={() => onChange({ ...filters, onlyAcceptsAdhesion: !filters.onlyAcceptsAdhesion })} className={`rounded-full border px-3 py-2 text-sm ${filters.onlyAcceptsAdhesion ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-300 text-slate-700'}`}>
        Somente órgãos que permitem adesão
      </button>
      <button type="button" aria-pressed={filters.onlyAvailable} onClick={() => onChange({ ...filters, onlyAvailable: !filters.onlyAvailable })} className={`rounded-full border px-3 py-2 text-sm ${filters.onlyAvailable ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-300 text-slate-700'}`}>
        Somente com quantitativo remanescente
      </button>
      <label className="text-sm font-medium text-slate-700">Vigência restante
        <select value={filters.minDays || 0} onChange={event => {
          const value = Number(event.target.value);
          if (value === 0 || value === 30 || value === 60 || value === 90) onChange({ ...filters, minDays: value, over60Days: false });
        }} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:ring-2 focus:ring-blue-800">
          <option value={0}>Todas</option><option value={30}>Mais de 30 dias</option><option value={60}>Mais de 60 dias</option><option value={90}>Mais de 90 dias</option>
        </select>
      </label>
      <label className="text-sm font-medium text-slate-700">Vence em até
        <select value={filters.maxDays || 0} onChange={event => {
          const value = Number(event.target.value);
          if (value === 0 || value === 30 || value === 60 || value === 90) onChange({ ...filters, maxDays: value as ResultFilters['maxDays'] });
        }} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:ring-2 focus:ring-blue-800">
          <option value={0}>Qualquer prazo</option><option value={30}>30 dias</option><option value={60}>60 dias</option><option value={90}>90 dias</option>
        </select>
      </label>
      {(filters.onlyAcceptsAdhesion || filters.onlyAvailable) && <p className="w-full text-xs text-slate-600">Aceite e quantitativo remanescente são consultados automaticamente item a item; enquanto a consulta não termina, o item fica fora destes filtros. Desative para ver também os não confirmados.</p>}
    </div>
  );
}
