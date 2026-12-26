/**
 * @fileoverview Formulário de pesquisa de Atas de Registro de Preços com filtros básicos e avançados.
 *
 * @module components/SearchForm
 */
'use client';

import { useState } from 'react';
import { SearchFilters } from '@/types';
import { getDefaultDateRange, getDefaultValidityRange } from '@/lib/referenceDate';
import { Calendar, Search, Filter, X } from 'lucide-react';

/** Propriedades de {@link SearchForm} */
interface SearchFormProps {
  /** Callback disparado ao submeter os filtros preenchidos */
  onSearch: (filters: SearchFilters) => void;
  /** Indica estado de carregamento para desabilitar o botão de submissão */
  isLoading: boolean;
  referenceDate: string;
  initialFilters?: SearchFilters;
}

function defaultSearchFilters(referenceDate: string): SearchFilters {
  const { min, max } = getDefaultDateRange(referenceDate);
  const validity = getDefaultValidityRange(referenceDate);
  return {
    esfera: ['F'],
    apenasVigentesHoje: true,
    dataVigenciaInicialMin: min,
    dataVigenciaInicialMax: max,
    dataVigenciaFinalMin: validity.min,
    dataVigenciaFinalMax: validity.max,
    tamanhoPagina: 100,
  };
}

/**
 * Formulário interativo para busca de itens ARP por PDM, CATMAT, palavra-chave, esfera e vigência.
 *
 * @param {SearchFormProps} props
 * @returns {JSX.Element}
 */
export function SearchForm({ onSearch, isLoading, referenceDate, initialFilters }: SearchFormProps) {
  const [filters, setFilters] = useState<SearchFilters>(() => initialFilters || defaultSearchFilters(referenceDate));
  
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [catalog, setCatalog] = useState<{ resultado: Array<{ codigoItem: number; descricaoItem?: string | null; codigoPdm?: number | null; nomePdm?: string | null }>; totalRegistros: number } | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');

  const consultarCatalogo = async () => {
    setCatalogLoading(true);
    setCatalogError('');
    setCatalog(null);
    try {
      const response = await fetch('/api/atas/catalogo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termo: filters.palavraChave, tipo: filters.tipoItem === 'Serviço' ? 'servico' : 'material' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Não foi possível consultar o catálogo.');
      setCatalog(result);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : 'Não foi possível consultar o catálogo.');
    } finally { setCatalogLoading(false); }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch({ ...filters, pagina: 1 });
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFilters(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value,
    }));
  };

  const handleClear = () => {
    const { min, max } = getDefaultDateRange(referenceDate);
    const validity = getDefaultValidityRange(referenceDate);
    setFilters({
      esfera: ['F'],
      apenasVigentesHoje: true,
      dataVigenciaInicialMin: min,
      dataVigenciaInicialMax: max,
      dataVigenciaFinalMin: validity.min,
      dataVigenciaFinalMax: validity.max,
      tamanhoPagina: 100,
      pagina: 1,
      codigoPdm: '',
      codigoCatmat: '',
      palavraChave: '',
      tipoItem: '',
      niFornecedor: '',
      codigoModalidadeCompra: '',
      numeroCompra: '',
      codigoUnidadeGerenciadoraFiltro: '',
      uf: '',
    });
    setCatalog(null);
    setCatalogError('');
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sm:col-span-2 lg:col-span-4">
          <label htmlFor="palavraChave" className="mb-2 block text-sm font-semibold text-slate-700">
            Descrição e especificação
          </label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              id="palavraChave"
              name="palavraChave"
              value={filters.palavraChave || ''}
              disabled={catalogLoading}
              onChange={event => { handleChange(event); setCatalog(null); setCatalogError(''); }}
              placeholder="Ex: computador 16gb ssd, notebook i7, papel A4 ou número da ata"
              className="w-full rounded-lg border border-slate-300 py-3.5 pl-10 pr-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-800"
            />
          </div>
          <p className="mt-1 text-xs text-slate-500">Todos os termos devem aparecer na descrição do item. Ex.: microcomputador 16gb ssd.</p>
          <button type="button" onClick={consultarCatalogo} disabled={catalogLoading || (filters.palavraChave?.trim().length || 0) < 2} className="mt-2 text-sm text-blue-700 underline disabled:opacity-50">
            {catalogLoading ? 'Consultando catálogo...' : 'Encontrar códigos para esta descrição'}
          </button>
          {catalogError && <p role="alert" className="mt-1 text-sm text-red-700">{catalogError}</p>}
          {catalog && <div className="mt-2 rounded-lg border p-2 text-sm">
            <p>{catalog.totalRegistros === 0 ? 'Nenhum código encontrado no catálogo.' : `Códigos encontrados: ${catalog.totalRegistros}. Mostrando até 20; a descrição continua valendo como filtro.`}</p>
            <ul className="mt-1 max-h-48 overflow-auto">
              {catalog.resultado.map(entry => <li key={entry.codigoItem} className="py-1">
                <span className="text-slate-800">{filters.tipoItem === 'Serviço' ? 'CATSER' : 'CATMAT'} {entry.codigoItem} — {entry.descricaoItem || entry.nomePdm || 'Sem descrição'}</span>{' '}
                <button type="button" className="text-blue-700 underline" onClick={() => {
                  setFilters(prev => ({ ...prev, codigoCatmat: String(entry.codigoItem) }));
                  setCatalog(null);
                }}>refinar por este código</button>
                {entry.codigoPdm != null && <>{' '}<button type="button" className="text-blue-700 underline" onClick={() => {
                  setFilters(prev => ({ ...prev, codigoPdm: String(entry.codigoPdm), codigoCatmat: '' }));
                  setCatalog(null);
                }}>buscar pelo PDM {entry.codigoPdm} (mais amplo)</button></>}
              </li>)}
            </ul>
          </div>}
        </div>
      </div>

        {showAdvanced && <div>
          <label htmlFor="codigoCatmat" className="mb-1 block text-sm font-semibold text-slate-700">
            CATMAT/CATSER (opcional, refinamento)
          </label>
          <input
            type="text"
            id="codigoCatmat"
            name="codigoCatmat"
            value={filters.codigoCatmat || ''}
            onChange={handleChange}
            placeholder="Ex: 382959"
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-800"
          />
          <p className="mt-1 text-xs text-slate-500">Não sabe o código? <a href="https://catalogo.compras.gov.br/cnbs-web/busca" target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">Buscar CATMAT/CATSER no catálogo oficial</a> ou use “Encontrar códigos para esta descrição” acima.</p>
        </div>}

      {showAdvanced && <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <span className="block text-sm font-medium text-gray-700 mb-1">Esfera</span>
          <details className="relative rounded-lg border border-gray-300 bg-white">
            <summary className="cursor-pointer px-3 py-2 text-sm">{filters.esfera.length === 3 ? 'Todas' : filters.esfera.map(value => ({ F: 'Federal', E: 'Estadual', M: 'Municipal' })[value]).join(', ') || 'Selecione'}</summary>
            <fieldset className="space-y-2 border-t p-3 text-sm">
              <legend className="sr-only">Selecionar esferas</legend>
              <label className="flex gap-2"><input type="checkbox" checked={filters.esfera.length === 3} onChange={event => setFilters(prev => ({ ...prev, esfera: event.target.checked ? ['F', 'E', 'M'] : ['F'] }))} />Todas</label>
              {([['F', 'Federal'], ['E', 'Estadual'], ['M', 'Municipal']] as const).map(([value, label]) => (
                <label key={value} className="flex gap-2"><input type="checkbox" checked={filters.esfera.includes(value)} onChange={event => setFilters(prev => ({ ...prev, esfera: event.target.checked ? [...prev.esfera, value] : prev.esfera.filter(entry => entry !== value) }))} />{label}</label>
              ))}
            </fieldset>
          </details>
          <p className="mt-1 text-xs text-gray-500">A esfera é verificada no cadastro de órgãos do governo.</p>
        </div>

        <div>
          <label htmlFor="dataVigenciaFinalMin" className="block text-sm font-medium text-gray-700 mb-1 flex items-center gap-1">
            <Calendar className="w-4 h-4" />
            Validade da ata a partir de
          </label>
          <input
            type="date"
            id="dataVigenciaFinalMin"
            name="dataVigenciaFinalMin"
            value={filters.dataVigenciaFinalMin || ''}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div>
          <label htmlFor="dataVigenciaFinalMax" className="block text-sm font-medium text-gray-700 mb-1 flex items-center gap-1">
            <Calendar className="w-4 h-4" />
            Validade da ata até
          </label>
          <input
            type="date"
            id="dataVigenciaFinalMax"
            name="dataVigenciaFinalMax"
            value={filters.dataVigenciaFinalMax || ''}
            onChange={handleChange}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex items-end">
          <label className="flex items-center cursor-pointer w-full">
            <input
              type="checkbox"
              name="apenasVigentesHoje"
              checked={filters.apenasVigentesHoje}
              onChange={handleChange}
              className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <span className="ml-2 text-sm text-gray-700">Apenas atas vigentes hoje</span>
          </label>
        </div>
      </div>


      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm text-gray-700">UASG gerenciadora
          <input type="text" inputMode="numeric" name="codigoUnidadeGerenciadoraFiltro" value={filters.codigoUnidadeGerenciadoraFiltro || ''} onChange={handleChange} placeholder="Ex: 153178" className="mt-1 block w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="text-sm text-gray-700">Estado da unidade gerenciadora
          <select name="uf" value={filters.uf || ''} onChange={handleChange} className="mt-1 block w-full rounded-lg border px-3 py-2">
            <option value="">Todos os estados</option>
            {['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'].map(uf => <option key={uf} value={uf}>{uf}</option>)}
          </select>
        </label>
      </div>
      </>}

      {showAdvanced && (
        <div id="filtros-adicionais" className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
          <label className="text-sm text-gray-700">Início da vigência a partir de
            <input type="date" name="dataVigenciaInicialMin" value={filters.dataVigenciaInicialMin || ''} onChange={handleChange} className="mt-1 block w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm text-gray-700">Início da vigência até
            <input type="date" name="dataVigenciaInicialMax" value={filters.dataVigenciaInicialMax || ''} onChange={handleChange} className="mt-1 block w-full rounded-lg border px-3 py-2" />
          </label>
          <div>
            <label htmlFor="codigoPdm" className="mb-1 block text-sm text-gray-700">
            PDM (opcional)
          </label>
          <input
            type="text"
            id="codigoPdm"
            name="codigoPdm"
            value={filters.codigoPdm || ''}
            onChange={handleChange}
            placeholder="Ex: 6661"
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-800"
          />
        </div>
          <label className="text-sm text-gray-700">Tipo de item
            <select name="tipoItem" value={filters.tipoItem || ''} onChange={handleChange} className="mt-1 block w-full rounded-lg border px-3 py-2">
              <option value="">Material e serviço</option>
              <option value="Material">Somente material</option>
              <option value="Serviço">Somente serviço</option>
            </select>
          </label>
          <label className="text-sm text-gray-700">CNPJ/CPF do fornecedor
            <input type="text" inputMode="numeric" name="niFornecedor" value={filters.niFornecedor || ''} onChange={handleChange} placeholder="Somente números" className="mt-1 block w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm text-gray-700">Modalidade da compra (código)
            <input type="text" inputMode="numeric" name="codigoModalidadeCompra" value={filters.codigoModalidadeCompra || ''} onChange={handleChange} placeholder="Ex: 5 (pregão)" className="mt-1 block w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm text-gray-700">Número da compra
            <input type="text" inputMode="numeric" name="numeroCompra" value={filters.numeroCompra || ''} onChange={handleChange} placeholder="Ex: 900142025" className="mt-1 block w-full rounded-lg border px-3 py-2" />
          </label>
          <p className="text-xs text-gray-600 sm:col-span-2">O Portal exige esse intervalo. Por padrão, busca atas iniciadas nos últimos 12 meses; amplie as datas para pesquisar atas mais antigas. O estado considera o cadastro atual de unidades ativas e é aplicado à página carregada.</p>
        </div>
      )}

      {showAdvanced && <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={filters.fonte === 'base-csv'}
          onChange={event => setFilters(current => ({ ...current, fonte: event.target.checked ? 'base-csv' : 'api' }))}
          className="mt-1 h-4 w-4" />
        <span>Pesquisar na <strong>base local CSV oficial</strong> (repositório de dados abertos, atualização semanal) em vez da API — útil quando o Portal está fora do ar ou lento. Sem marcar, a base local entra automaticamente se a API falhar.</span>
      </label>}

      {/* Botões de ação */}
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
        <button
          type="submit"
          disabled={isLoading || filters.esfera.length === 0}
          className="flex items-center gap-2 rounded-lg bg-blue-800 px-6 py-2.5 font-semibold text-white transition-colors hover:bg-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Search className="w-5 h-5" />
          {isLoading ? 'Buscando...' : 'Buscar Atas'}
        </button>

        <button
          type="button"
          onClick={handleClear}
          disabled={catalogLoading}
          className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400"
        >
          <X className="w-4 h-4" />
          Limpar
        </button>

        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          aria-expanded={showAdvanced}
          aria-controls="filtros-adicionais"
          className="ml-auto flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400"
        >
          <Filter className="w-4 h-4" />
          {showAdvanced ? 'Menos filtros' : 'Mais filtros'}
        </button>
        {showAdvanced && <label className="text-sm text-gray-700">Itens por página
          <select value={filters.tamanhoPagina ?? 10} onChange={event => {
            const value = Number(event.target.value);
            if ([10, 20, 50, 100, 500].includes(value)) setFilters(prev => ({ ...prev, tamanhoPagina: value }));
          }} className="ml-2 rounded-lg border px-3 py-2">
            {[10, 20, 50, 100, 500].map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>}
      </div>
      {filters.esfera.length === 0 && <p role="alert" className="text-sm text-red-700">Selecione pelo menos uma esfera para pesquisar.</p>}
      <p className="text-xs text-slate-600">Data de referência do Portal de Compras (horário de Brasília): {referenceDate.split('-').reverse().join('/')}.</p>
    </form>
  );
}