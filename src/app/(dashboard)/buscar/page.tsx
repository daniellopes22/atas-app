'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { SearchForm } from '@/components/SearchForm';
import ResultsTable from '@/components/ResultsTable';
import ExportButtons from '@/components/ExportButtons';
import AtaGroupedResults from '@/components/AtaGroupedResults';
import SpreadsheetPicker from '@/components/SpreadsheetPicker';
import ItemDetailDrawer from '@/components/ItemDetailsDrawer';
import { ARPItem, ConnectedSpreadsheet, SheetType, SearchFilters } from '@/types';
import { itemSelectionKey } from '@/lib/itemSelection';
import { SELECTION_STORAGE_KEY, readSelection, serializeSelection } from '@/lib/selectedStorage';
import { filterResults, initialResultFilters, type ResultFilters } from '@/lib/filterResults';
import { FilterPills } from '@/components/FilterPills';
import HealthStatusBanner from '@/components/HealthStatusBanner';
import { useDashboardShell } from '@/components/DashboardShell';
import { marcaResponseSchema, saldoAdesaoSchema } from '@/lib/validation';
import { getDefaultDateRange, getDefaultValidityRange } from '@/lib/referenceDate';
import { OnboardingCard } from '@/components/OnboardingCard';
import { SavedSearches } from '@/components/SavedSearches';
import { SelectionBar } from '@/components/SelectionBar';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { useFocusTrap } from '@/components/useFocusTrap';

// Force dynamic rendering for this page
export const dynamic = 'force-dynamic';

const searchFilterKeys = [
  'codigoPdm', 'codigoCatmat', 'codigoUnidadeGerenciadoraFiltro', 'palavraChave', 'tipoItem', 'niFornecedor', 'codigoModalidadeCompra', 'numeroCompra', 'uf', 'esfera',
  'dataVigenciaInicialMin', 'dataVigenciaInicialMax', 'dataVigenciaFinalMin', 'dataVigenciaFinalMax',
  'apenasVigentesHoje', 'pagina', 'tamanhoPagina',
];

function searchFilterSignature(params: URLSearchParams): string {
  return JSON.stringify(searchFilterKeys.map(key => [key, params.get(key) || '']));
}

function hasSearchFilters(params: URLSearchParams): boolean {
  return searchFilterKeys.some(key => params.has(key));
}

function readSearchFilters(params: URLSearchParams, referenceDate: string): SearchFilters {
  const { min, max } = getDefaultDateRange(referenceDate);
  const validity = getDefaultValidityRange(referenceDate);
  const spheres = (params.get('esfera') || 'F').split(',').filter(
    (value): value is 'F' | 'E' | 'M' => value === 'F' || value === 'E' || value === 'M',
  );
  const page = Number(params.get('pagina'));
  const pageSize = Number(params.get('tamanhoPagina'));
  return {
    codigoPdm: params.get('codigoPdm') || '',
    codigoCatmat: params.get('codigoCatmat') || '',
    codigoUnidadeGerenciadoraFiltro: params.get('codigoUnidadeGerenciadoraFiltro') || '',
    palavraChave: params.get('palavraChave') || '',
    tipoItem: params.get('tipoItem') || '',
    niFornecedor: params.get('niFornecedor') || '',
    codigoModalidadeCompra: params.get('codigoModalidadeCompra') || '',
    numeroCompra: params.get('numeroCompra') || '',
    uf: params.get('uf') || '',
    esfera: spheres.length ? spheres : ['F'],
    dataVigenciaInicialMin: params.get('dataVigenciaInicialMin') || min,
    dataVigenciaInicialMax: params.get('dataVigenciaInicialMax') || max,
    dataVigenciaFinalMin: params.get('dataVigenciaFinalMin') || validity.min,
    dataVigenciaFinalMax: params.get('dataVigenciaFinalMax') || validity.max,
    apenasVigentesHoje: params.get('apenasVigentesHoje') !== 'false',
    pagina: Number.isSafeInteger(page) && page > 0 ? page : 1,
    tamanhoPagina: [10, 20, 50, 100, 500].includes(pageSize) ? pageSize : 100,
  };
}

function writeSearchFilters(params: URLSearchParams, filters: SearchFilters): void {
  searchFilterKeys.forEach(key => params.delete(key));
  const textFields: Array<keyof SearchFilters> = [
    'codigoPdm', 'codigoCatmat', 'codigoUnidadeGerenciadoraFiltro', 'palavraChave', 'tipoItem', 'niFornecedor', 'codigoModalidadeCompra', 'numeroCompra', 'uf',
    'dataVigenciaInicialMin', 'dataVigenciaInicialMax', 'dataVigenciaFinalMin', 'dataVigenciaFinalMax',
  ];
  textFields.forEach(key => {
    const value = filters[key];
    if (typeof value === 'string' && value) params.set(key, value);
  });
  if (filters.esfera.length) params.set('esfera', filters.esfera.join(','));
  params.set('apenasVigentesHoje', String(filters.apenasVigentesHoje));
  params.set('pagina', String(filters.pagina || 1));
  params.set('tamanhoPagina', String(filters.tamanhoPagina || 100));
}

function readResultFilters(params: URLSearchParams): ResultFilters {
  const sort = params.get('resultSort');
  const validSorts: ResultFilters['sort'][] = [
    'price', 'price-desc', 'quantity', 'quantity-asc', 'balance', 'balance-asc', 'validity', 'validity-asc',
  ];
  const minDays = Number(params.get('resultMinDays'));
  const maxDays = Number(params.get('resultMaxDays'));
  return {
    text: params.get('resultText') || '',
    onlyAcceptsAdhesion: params.get('resultOnlyAcceptsAdhesion') !== 'false',
    onlyAvailable: params.get('resultOnlyAvailable') === 'true',
    over60Days: params.get('resultOver60Days') === 'true',
    minDays: [0, 30, 60, 90].includes(minDays) ? minDays as ResultFilters['minDays'] : undefined,
    maxDays: [0, 30, 60, 90].includes(maxDays) ? maxDays as ResultFilters['maxDays'] : undefined,
    sort: validSorts.includes(sort as ResultFilters['sort']) ? sort as ResultFilters['sort'] : initialResultFilters.sort,
  };
}

export default function BuscarPage() {
  const { setSelectedCount } = useDashboardShell();
  const { showToast } = useToast();
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const [items, setItems] = useState<ARPItem[]>([]);
  const [lastFilters, setLastFilters] = useState<SearchFilters | null>(null);
  const [pageInfo, setPageInfo] = useState({ pagina: 1, totalPaginas: 0 });
  const lastUrlFilterSignature = useRef<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [slowSearch, setSlowSearch] = useState(false);
  const [unknownSpheres, setUnknownSpheres] = useState(0);
  const [buscaAmpla, setBuscaAmpla] = useState<{ paginasVarridas: number; totalPaginasFonte: number; parcial: boolean } | null>(null);
  const [baseCsvInfo, setBaseCsvInfo] = useState<{ atualizadaEm: string | null; itensVigentes: number; apiIndisponivel?: boolean } | null>(null);
  const searchController = useRef<AbortController | null>(null);
  const balanceController = useRef<AbortController | null>(null);
  const closeItemDetailsRef = useRef<() => void>(() => {});
  const brandController = useRef<AbortController | null>(null);
  const [balanceStatus, setBalanceStatus] = useState<Record<string, 'loading' | 'done' | 'error'>>({});
  const [brandStatus, setBrandStatus] = useState<Record<string, 'loading' | 'done' | 'none' | 'ambiguous' | 'error'>>({});
  const [brandErrors, setBrandErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [selectedRecords, setSelectedRecords] = useState<Record<string, ARPItem>>({});
  const [selectionStorageStatus, setSelectionStorageStatus] = useState<'loading' | 'saved' | 'error'>('loading');
  const [uasgOrgao, setUasgOrgao] = useState('');
  const [uasgRascunho, setUasgRascunho] = useState('');
  const [uasgError, setUasgError] = useState('');
  const selectedItems = useMemo(() => Object.fromEntries(Object.keys(selectedRecords).map(key => [key, true])), [selectedRecords]);
  const [sheetType, setSheetType] = useState<SheetType>('consumo');
  const [showPicker, setShowPicker] = useState(false);
  const [connectedSpreadsheet, setConnectedSpreadsheet] = useState<ConnectedSpreadsheet | null>(() => {
    const sheetId = searchParams.get('sheetId');
    const sheetName = searchParams.get('sheetName');
    const provider = searchParams.get('provider');
    const driveId = searchParams.get('driveId');

    if (sheetId && sheetName && (provider === 'google' || provider === 'microsoft')) {
      return { id: sheetId, name: sheetName, provider, driveId: driveId || undefined, sheets: [] };
    }
    return null;
  });
  const [detailItem, setDetailItem] = useState<ARPItem | null>(null);
  const [viewMode, setViewMode] = useState<'agrupado' | 'lista'>(() =>
    searchParams.get('viewMode') === 'agrupado' ? 'agrupado' : 'lista');
  const [resultFilters, setResultFilters] = useState<ResultFilters>(() => readResultFilters(new URLSearchParams(queryString)));
  const [localMode, setLocalMode] = useState<boolean | null>(null);
  const [referenceDate, setReferenceDate] = useState<string | null>(null);
  const initialSearchFilters = useMemo(
    () => referenceDate ? readSearchFilters(new URLSearchParams(queryString), referenceDate) : null,
    [queryString, referenceDate],
  );
  const [dateError, setDateError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<Array<{ index: number; numeroAta: string; numeroItem: number }> | null>(null);
  const [resolvingDuplicates, setResolvingDuplicates] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const duplicatesDialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(duplicatesDialogRef, duplicates !== null);

  useEffect(() => {
    let savedUasg = '';
    try {
      savedUasg = window.localStorage.getItem('pesquisa-atas-uasg-v1') || '';
      if (savedUasg && !/^\d{1,12}$/.test(savedUasg)) throw new Error('UASG armazenada inválida.');
      setUasgOrgao(savedUasg);
      setUasgRascunho(savedUasg);
    } catch (error) {
      console.error('Não foi possível restaurar a UASG:', error);
      setUasgError('Não foi possível restaurar a UASG. Informe-a novamente para revalidar os saldos.');
      savedUasg = '';
    }
    try {
      const saved = window.localStorage.getItem(SELECTION_STORAGE_KEY);
      if (saved) {
        const selection = readSelection(saved);
        for (const [key, item] of Object.entries(selection)) {
          if (item.saldoAdesao) selection[key] = { ...item, saldoAdesao: undefined };
          if (item.uasgReferenciaLimiteManual !== savedUasg) selection[key] = { ...selection[key], limiteManualAdesao: undefined, justificativaLimiteManual: undefined, uasgReferenciaLimiteManual: undefined };
        }
        setSelectedRecords(selection);
      }
      setSelectionStorageStatus('saved');
    } catch (error) {
      console.error('Não foi possível restaurar a seleção:', error);
      setSelectionStorageStatus('error');
    }
  }, []);

  useEffect(() => {
    if (selectionStorageStatus !== 'saved') return;
    try {
      window.localStorage.setItem(SELECTION_STORAGE_KEY, serializeSelection(selectedRecords));
    } catch (error) {
      console.error('Não foi possível salvar a seleção:', error);
      setSelectionStorageStatus('error');
    }
  }, [selectedRecords, selectionStorageStatus]);

  useEffect(() => {
    return () => { searchController.current?.abort(); balanceController.current?.abort(); brandController.current?.abort(); };
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditing = target instanceof HTMLElement &&
        (target.isContentEditable || target.matches('input, textarea, select'));
      if (!isEditing && (event.key === '/' || (event.ctrlKey && event.key.toLowerCase() === 'k'))) {
        event.preventDefault();
        document.getElementById('palavraChave')?.focus();
      }
      if (event.key === 'Escape') {
        closeItemDetailsRef.current();
        if (showPicker) setShowPicker(false);
        if (duplicates && !resolvingDuplicates) setDuplicates(null);
      }
    };
    document.addEventListener('keydown', handleShortcut);
    return () => document.removeEventListener('keydown', handleShortcut);
  }, [duplicates, resolvingDuplicates, showPicker]);

  const loadReferenceDate = useCallback(async () => {
    setDateError(null);
    try {
      const response = await fetch('/api/data-referencia', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || typeof data.data !== 'string') throw new Error(data.error || 'Não foi possível confirmar a data atual.');
      setReferenceDate(data.data);
    } catch (error) {
      setDateError(error instanceof Error ? error.message : 'Não foi possível confirmar a data atual.');
    }
  }, []);

  useEffect(() => { void loadReferenceDate(); }, [loadReferenceDate]);

  useEffect(() => {
    fetch('/api/local-mode')
      .then(response => response.json())
      .then(data => setLocalMode(data.enabled === true))
      .catch(() => setLocalMode(false));
  }, []);

  useEffect(() => {
    if (status === 'unauthenticated' && localMode === false) {
      router.push('/login');
    }
  }, [status, router, localMode]);


  const loadBalances = useCallback((results: ARPItem[]) => {
    const controller = new AbortController();
    balanceController.current = controller;
    setBalanceStatus(Object.fromEntries(results.map(item => [itemSelectionKey(item), 'loading'])));
    let next = 0;
    const worker = async () => {
      while (next < results.length && !controller.signal.aborted) {
        const item = results[next++];
        const key = itemSelectionKey(item);
        try {
          const response = await fetch('/api/atas/adesoes', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
            body: JSON.stringify({ numeroAta: item.numeroAtaRegistroPreco, unidadeGerenciadora: item.codigoUnidadeGerenciadora, numeroItem: item.numeroItem, quantidadeAta: item.quantidadeAta, uasgProprioOrgao: uasgOrgao || undefined, maximoAdesao: item.maximoAdesao || undefined }),
          });
          if (!response.ok) throw new Error('Consulta de adesões não concluída.');
          const data = await response.json();
          const saldo = saldoAdesaoSchema.parse(data.saldo);
          if (controller.signal.aborted) return;
          setItems(previous => previous.map(current => itemSelectionKey(current) === key && !current.saldoAdesao ? { ...current, saldoAdesao: saldo } : current));
          setSelectedRecords(previous => previous[key] && !previous[key].saldoAdesao ? { ...previous, [key]: { ...previous[key], saldoAdesao: saldo } } : previous);
          setDetailItem(previous => previous && itemSelectionKey(previous) === key && !previous.saldoAdesao ? { ...previous, saldoAdesao: saldo } : previous);
          setBalanceStatus(previous => ({ ...previous, [key]: 'done' }));
        } catch (error) {
          if (controller.signal.aborted) return;
          console.error('Não foi possível consultar as adesões do item:', error);
          setBalanceStatus(previous => previous[key] === 'done' ? previous : { ...previous, [key]: 'error' });
        }
      }
    };
    for (let i = 0; i < Math.min(results.length, 3); i++) void worker();
  }, [uasgOrgao]);

  const consultBrand = useCallback(async (item: ARPItem, signal: AbortSignal) => {
    const key = itemSelectionKey(item);
    setBrandStatus(previous => ({ ...previous, [key]: 'loading' }));
    setBrandErrors(previous => ({ ...previous, [key]: '' }));
    try {
      const response = await fetch('/api/atas/marca', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ idCompra: item.idCompra, numeroItem: item.numeroItem, codigoCatmat: item.codigoCatmat, niFornecedor: item.niFornecedor }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Não foi possível consultar a marca.');
      const result = marcaResponseSchema.parse(body);
      if (signal.aborted) return;
      if (result.situacao === 'encontrada') {
        setItems(previous => previous.map(current => itemSelectionKey(current) === key ? { ...current, marcaModelo: result.marca } : current));
        setSelectedRecords(previous => previous[key] ? { ...previous, [key]: { ...previous[key], marcaModelo: result.marca } } : previous);
        setDetailItem(previous => previous && itemSelectionKey(previous) === key ? { ...previous, marcaModelo: result.marca } : previous);
        setBrandStatus(previous => ({ ...previous, [key]: 'done' }));
      } else {
        setItems(previous => previous.map(current => itemSelectionKey(current) === key ? { ...current, marcaModelo: '' } : current));
        setSelectedRecords(previous => previous[key] ? { ...previous, [key]: { ...previous[key], marcaModelo: '' } } : previous);
        setDetailItem(previous => previous && itemSelectionKey(previous) === key ? { ...previous, marcaModelo: '' } : previous);
        setBrandStatus(previous => ({ ...previous, [key]: result.situacao === 'ambiguo' ? 'ambiguous' : 'none' }));
      }
    } catch (error) {
      if (signal.aborted) return;
      console.error('Não foi possível consultar a marca:', error);
      setItems(previous => previous.map(current => itemSelectionKey(current) === key ? { ...current, marcaModelo: '' } : current));
      setSelectedRecords(previous => previous[key] ? { ...previous, [key]: { ...previous[key], marcaModelo: '' } } : previous);
      setDetailItem(previous => previous && itemSelectionKey(previous) === key ? { ...previous, marcaModelo: '' } : previous);
      setBrandErrors(previous => ({ ...previous, [key]: error instanceof Error ? error.message : 'Não foi possível consultar a marca.' }));
      setBrandStatus(previous => ({ ...previous, [key]: 'error' }));
    }
  }, []);

  const loadBrands = useCallback((results: ARPItem[]) => {
    const controller = new AbortController();
    brandController.current = controller;
    setBrandStatus(Object.fromEntries(results.map(item => [itemSelectionKey(item), 'loading'])));
    setBrandErrors({});
    let next = 0;
    const worker = async () => {
      while (next < results.length && !controller.signal.aborted) await consultBrand(results[next++], controller.signal);
    };
    for (let i = 0; i < Math.min(results.length, 3); i++) void worker();
  }, [consultBrand]);

  const handleSearch = useCallback(async (filters: SearchFilters, syncUrl = true) => {
    const params = new URLSearchParams(queryString);
    if (syncUrl) {
      params.delete('detail');
      params.delete('detailTab');
      writeSearchFilters(params, filters);
      setDetailItem(null);
      router.push(`/buscar?${params.toString()}${window.location.hash}`, { scroll: false });
    }
    lastUrlFilterSignature.current = searchFilterSignature(params);
    balanceController.current?.abort();
    brandController.current?.abort();
    setBrandStatus(previous => Object.fromEntries(Object.entries(previous).map(([key, state]) => [key, state === 'loading' ? 'error' : state])));
    setBalanceStatus(previous => Object.fromEntries(Object.entries(previous).map(([key, state]) => [key, state === 'loading' ? 'error' : state])));
    const controller = new AbortController();
    searchController.current = controller;
    const slowTimer = window.setTimeout(() => setSlowSearch(true), 20_000);
    setSlowSearch(false);
    setUnknownSpheres(0);
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/atas/buscar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(filters),
        signal: controller.signal,
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || 'Erro ao buscar itens');
      }

      const data = await response.json();
      if (controller.signal.aborted) return;
      if (typeof data.referenceDate !== 'string') throw new Error('O Portal não informou a data de referência da pesquisa.');
      setReferenceDate(data.referenceDate);
      setItems(data.items || []);
      setSelectedRecords(previous => {
        const next = { ...previous };
        for (const item of data.items as ARPItem[]) {
          const key = itemSelectionKey(item);
          if (next[key]) next[key] = {
            ...item,
            quantidadeDesejadaAdesao: next[key].quantidadeDesejadaAdesao,
            limiteManualAdesao: next[key].limiteManualAdesao,
            justificativaLimiteManual: next[key].justificativaLimiteManual,
            uasgReferenciaLimiteManual: next[key].uasgReferenciaLimiteManual,
          };
        }
        return next;
      });
      loadBalances(data.items || []);
      loadBrands(data.items || []);
      setUnknownSpheres(data.esferaNaoConfirmada || 0);
      setBuscaAmpla(data.buscaAmpla || null);
      setBaseCsvInfo(data.fonte === 'base-csv' && data.baseCsv ? { ...data.baseCsv, apiIndisponivel: data.apiIndisponivel } : null);
      setPageInfo({ pagina: data.pagina, totalPaginas: data.paginasNavegaveis });
      setLastFilters(filters);
    } catch (err: unknown) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Erro inesperado na busca');
        setItems([]);
      }
    } finally {
      window.clearTimeout(slowTimer);
      searchController.current = null;
      setSlowSearch(false);
      setIsLoading(false);
    }
  }, [loadBalances, loadBrands, queryString, router]);

  useEffect(() => {
    if (!referenceDate) return;
    const params = new URLSearchParams(queryString);
    if (!hasSearchFilters(params)) {
      if (lastUrlFilterSignature.current !== null) {
        lastUrlFilterSignature.current = null;
        setLastFilters(null);
        setItems([]);
        setPageInfo({ pagina: 1, totalPaginas: 0 });
        setError(null);
      }
      return;
    }
    const signature = searchFilterSignature(params);
    if (signature === lastUrlFilterSignature.current) return;
    lastUrlFilterSignature.current = signature;
    void handleSearch(readSearchFilters(params, referenceDate), false);
  }, [handleSearch, queryString, referenceDate]);

  useEffect(() => {
    const detailKey = new URLSearchParams(queryString).get('detail');
    if (!detailKey) {
      setDetailItem(null);
      return;
    }
    const item = selectedRecords[detailKey] || items.find(candidate => itemSelectionKey(candidate) === detailKey);
    if (item) setDetailItem(item);
  }, [items, queryString, selectedRecords]);

  useEffect(() => {
    const params = new URLSearchParams(queryString);
    setResultFilters(readResultFilters(params));
    setViewMode(params.get('viewMode') === 'agrupado' ? 'agrupado' : 'lista');
  }, [queryString]);

  const updateResultFilters = (filters: ResultFilters) => {
    setResultFilters(filters);
    const params = new URLSearchParams(queryString);
    params.set('resultText', filters.text);
    params.set('resultOnlyAcceptsAdhesion', String(filters.onlyAcceptsAdhesion));
    params.set('resultOnlyAvailable', String(filters.onlyAvailable));
    params.set('resultOver60Days', String(filters.over60Days));
    if (filters.minDays !== undefined) params.set('resultMinDays', String(filters.minDays));
    else params.delete('resultMinDays');
    if (filters.maxDays) params.set('resultMaxDays', String(filters.maxDays));
    else params.delete('resultMaxDays');
    params.set('resultSort', filters.sort);
    router.replace(`/buscar?${params.toString()}${window.location.hash}`, { scroll: false });
  };

  const updateViewMode = (mode: 'agrupado' | 'lista') => {
    setViewMode(mode);
    const params = new URLSearchParams(queryString);
    params.set('viewMode', mode);
    router.replace(`/buscar?${params.toString()}${window.location.hash}`, { scroll: false });
  };

  const openItemDetails = (item: ARPItem) => {
    const key = itemSelectionKey(item);
    setDetailItem(selectedRecords[key] || item);
    const params = new URLSearchParams(queryString);
    params.set('detail', key);
    params.delete('detailTab');
    router.push(`/buscar?${params.toString()}${window.location.hash}`, { scroll: false });
  };

  const closeItemDetails = () => {
    setDetailItem(null);
    const params = new URLSearchParams(queryString);
    params.delete('detail');
    params.delete('detailTab');
    router.replace(`/buscar?${params.toString()}${window.location.hash}`, { scroll: false });
  };

  closeItemDetailsRef.current = closeItemDetails;

  const handleSelectionChange = useCallback((selected: Record<string, boolean>) => {
    setSelectedRecords(previous => {
      const next = { ...previous };
      for (const item of items) {
        const key = itemSelectionKey(item);
        if (selected[key]) next[key] = next[key] ? {
          ...item,
          quantidadeDesejadaAdesao: next[key].quantidadeDesejadaAdesao,
          limiteManualAdesao: next[key].limiteManualAdesao,
          justificativaLimiteManual: next[key].justificativaLimiteManual,
          uasgReferenciaLimiteManual: next[key].uasgReferenciaLimiteManual,
        } : item;
        else delete next[key];
      }
      return next;
    });
  }, [items]);

  const handleImportItems = useCallback((imported: ARPItem[]) => {
    const incoming = new Map<string, ARPItem>();
    let duplicates = 0;
    for (const item of imported) {
      const key = itemSelectionKey(item);
      if (selectedRecords[key] || incoming.has(key)) duplicates++;
      else incoming.set(key, item);
    }
    setSelectedRecords(previous => {
      const next = { ...previous };
      for (const [key, item] of incoming) if (!next[key]) next[key] = item;
      return next;
    });
    return { added: incoming.size, duplicates };
  }, [selectedRecords]);

  const handleClearSelection = () => setConfirmClearOpen(true);

  const aplicarUasg = () => {
    if (uasgRascunho === uasgOrgao) return;
    try {
      window.localStorage.setItem('pesquisa-atas-uasg-v1', uasgRascunho);
      setUasgError('');
    } catch (error) {
      console.error('Não foi possível salvar a UASG:', error);
      setUasgError('Não foi possível salvar a UASG neste navegador. Ela será usada somente enquanto esta página estiver aberta.');
    }
    if (searchController.current) {
      searchController.current.abort();
      setError('A pesquisa em andamento foi cancelada após a alteração da UASG. Faça a pesquisa novamente.');
    }
    balanceController.current?.abort();
    const limparSaldo = (item: ARPItem): ARPItem => ({ ...item, saldoAdesao: undefined, limiteManualAdesao: undefined, justificativaLimiteManual: undefined, uasgReferenciaLimiteManual: undefined });
    setItems(previous => previous.map(limparSaldo));
    setSelectedRecords(previous => Object.fromEntries(Object.entries(previous).map(([key, item]) => [key, limparSaldo(item)])));
    setDetailItem(previous => previous ? limparSaldo(previous) : null);
    setBalanceStatus(previous => Object.fromEntries(Object.keys(previous).map(key => [key, 'error'])));
    setUasgOrgao(uasgRascunho);
  };

  const pendingBalanceKeys = useMemo(
    () => new Set(Object.entries(balanceStatus).filter(([, state]) => state === 'loading').map(([key]) => key)),
    [balanceStatus],
  );
  const filteredItems = useMemo(
    () => referenceDate ? filterResults(items, resultFilters, referenceDate, pendingBalanceKeys) : [],
    [items, resultFilters, referenceDate, pendingBalanceKeys],
  );
  const balanceDone = Object.values(balanceStatus).filter(state => state !== 'loading').length;
  const balanceTotal = items.length;
  const selectedARPItems = Object.values(selectedRecords);
  const visibleSelectedCount = filteredItems.filter(item => selectedItems[itemSelectionKey(item)]).length;
  useEffect(() => {
    setSelectedCount(selectedARPItems.length);
  }, [selectedARPItems.length, setSelectedCount]);
  const destinationSheetName: Record<SheetType, string> = {
    consumo: 'Atas - Mat. Consumo',
    permanente: 'Atas - Mat. Permanente',
    contratos: 'Atas - Contratos',
  };

  const handleWriteToSpreadsheet = async (duplicateAction: 'check' | 'skip' | 'include' = 'check'): Promise<boolean> => {
    if (!connectedSpreadsheet) {
      setShowPicker(true);
      return false;
    }

    if (selectedARPItems.length === 0) {
      showToast('info', 'Selecione pelo menos um item na pesquisa para incluir na planilha.');
      return false;
    }

    try {
      const response = await fetch('/api/planilha/escrever', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: selectedARPItems,
          sheetType,
          spreadsheetId: connectedSpreadsheet.id,
          sheetName: destinationSheetName[sheetType],
          provider: connectedSpreadsheet.provider,
          driveId: connectedSpreadsheet.driveId,
          duplicateAction,
        }),
      });

      const result = await response.json();
      if (response.status === 409 && Array.isArray(result.duplicates)) {
        setDuplicates(result.duplicates);
        return false;
      }
      if (result.success) {
        showToast('success', result.updatedRows === 0
          ? 'Todos os itens já constam na planilha. Nenhuma linha foi inserida.'
          : `${result.updatedRows} linha(s) inserida(s)${result.updatedRange ? `: ${result.updatedRange}` : ''}. Confira o resultado na planilha.`, 8000);
        setDuplicates(null);
        setSelectedRecords({});
        return true;
      } else {
        throw new Error(result.error || 'Não foi possível inserir os itens.');
      }
    } catch (err: unknown) {
      showToast('error', `Não foi possível incluir na planilha. Sua seleção continua intacta; confira a conexão e tente de novo. ${err instanceof Error ? err.message : ''}`.trim(), 8000);
      throw err;
    }
  };

  const resolveDuplicates = async (action: 'skip' | 'include') => {
    setResolvingDuplicates(true);
    try {
      await handleWriteToSpreadsheet(action);
    } catch {
      // A mensagem já foi exibida por handleWriteToSpreadsheet.
    } finally {
      setResolvingDuplicates(false);
    }
  };

  const handleSpreadsheetSelected = (spreadsheet: { id: string; name: string; provider: 'google' | 'microsoft'; driveId?: string }) => {
    setConnectedSpreadsheet({ ...spreadsheet, sheets: [] });
    setShowPicker(false);
    // Atualizar URL
    const params = new URLSearchParams(queryString);
    params.delete('detail');
    params.set('sheetId', spreadsheet.id);
    params.set('sheetName', spreadsheet.name);
    params.set('provider', spreadsheet.provider);
    if (spreadsheet.driveId) params.set('driveId', spreadsheet.driveId);
    router.push(`/buscar?${params.toString()}${window.location.hash}`, { scroll: false });
  };

  const handleCreateStandardSheet = async (provider: 'google' | 'microsoft' | 'download', title: string) => {
    if (provider === 'download') {
      try {
        const { exportStandardWorkbook, downloadExcel } = await import('@/lib/excelExport');
        const blob = await exportStandardWorkbook(selectedARPItems, sheetType);
        downloadExcel(blob, 'Controle-de-Atas.xlsx');
      } catch (error) {
        showToast('error', `Não foi possível criar a planilha para baixar. Sua seleção continua intacta; tente de novo. ${error instanceof Error ? error.message : ''}`.trim(), 8000);
      }
      return;
    }

    try {
      const response = await fetch('/api/sheets/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, provider, driveId: connectedSpreadsheet?.driveId }),
      });

      const result = await response.json();
      if (result.success) {
        setConnectedSpreadsheet({
          id: result.spreadsheetId,
          name: result.spreadsheetName,
          provider: result.provider,
          driveId: connectedSpreadsheet?.driveId,
          sheets: result.sheets || [],
        });
        setShowPicker(false);
        const params = new URLSearchParams(queryString);
        params.delete('detail');
        params.set('sheetId', result.spreadsheetId);
        params.set('sheetName', result.spreadsheetName);
        params.set('provider', result.provider);
        if (connectedSpreadsheet?.driveId) params.set('driveId', connectedSpreadsheet.driveId);
        router.push(`/buscar?${params.toString()}${window.location.hash}`, { scroll: false });
        showToast('success', 'Planilha padrão criada e conectada. Já pode adicionar itens.');
      } else {
        showToast('error', `Não foi possível criar a planilha online. Você ainda pode baixar o arquivo ou copiar para colar. ${result.error || ''}`.trim(), 8000);
      }
    } catch (err: unknown) {
      showToast('error', `Não foi possível criar a planilha online. Você ainda pode baixar o arquivo ou copiar para colar. ${err instanceof Error ? err.message : ''}`.trim(), 8000);
    }
  };

  if (status === 'loading' || localMode === null || (status === 'unauthenticated' && !localMode)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent"></div>
      </div>
    );
  }

  return (
    <div className={`space-y-5 ${selectedARPItems.length > 0 ? 'pb-24' : ''}`}>
      <section>
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-800">Compras públicas</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Encontre uma Ata de Registro de Preços</h1>
        <p className="mt-2 max-w-3xl text-base leading-7 text-slate-600">Pesquise itens, confira informações do fornecedor e organize os resultados para sua planilha.</p>
      </section>
      <div id="status-sistema" className="scroll-mt-24"><HealthStatusBanner /></div>
      <OnboardingCard />
      <SavedSearches currentFilters={lastFilters} onOpen={filters => void handleSearch({ ...filters, pagina: 1 })} />
        <details className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <summary className="cursor-pointer text-sm font-medium text-slate-800">Dados do seu órgão (opcional)</summary>
          <label className="text-sm font-medium text-slate-800" htmlFor="uasg-orgao">UASG do seu órgão (opcional)</label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input id="uasg-orgao" inputMode="numeric" maxLength={12} value={uasgRascunho} onChange={event => setUasgRascunho(event.target.value.replace(/\D/g, ''))} className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <button type="button" onClick={aplicarUasg} disabled={uasgRascunho === uasgOrgao} className="rounded-md border border-blue-800 px-3 py-2 text-sm text-blue-800 disabled:opacity-50">Aplicar UASG</button>
          </div>
          <p className="mt-2 text-sm text-slate-600">Ao alterar a UASG, revalide os saldos dos itens selecionados.</p>
          {uasgError && <p role="alert" className="mt-2 text-sm text-rose-700">{uasgError}</p>}
        </details>
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Versão em desenvolvimento: não grave em planilhas reais. A integração ainda não foi validada com contas reais e não protege contra alterações simultâneas. Saldo e regularidade não são confirmados automaticamente.
        </div>
        <p role="status" className={`mb-3 text-xs ${selectionStorageStatus === 'error' ? 'text-red-700' : 'text-gray-600'}`}>
          {selectionStorageStatus === 'saved' ? 'Seleção salva automaticamente neste navegador.' : selectionStorageStatus === 'loading' ? 'Restaurando seleção...' : 'Não foi possível salvar ou restaurar a seleção neste navegador. Não feche a página antes de exportar.'}
        </p>
        {/* Alert de erro */}
        {error && (
          <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-800 text-sm flex items-center gap-2">
            <svg className="w-5 h-5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 001.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd"/>
            </svg>
            {error}
          </div>
        )}

        {/* Busca */}
        <div id="pesquisa" className="scroll-mt-24">{referenceDate && initialSearchFilters ? <SearchForm key={JSON.stringify(initialSearchFilters)} onSearch={handleSearch} isLoading={isLoading} referenceDate={referenceDate} initialFilters={initialSearchFilters} /> : (
          <div className="rounded-lg border bg-white p-4 text-sm">
            {dateError ? <><p role="alert" className="text-red-700">{dateError}</p><button type="button" onClick={() => void loadReferenceDate()} className="mt-3 rounded border px-3 py-2">Tentar novamente</button></> : 'Confirmando a data atual no Portal de Compras...'}
          </div>
        )}</div>
        {unknownSpheres > 0 && !isLoading && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Não foi possível confirmar a esfera de {unknownSpheres} item(ns) desta página; eles foram omitidos. A pesquisa pode estar incompleta.</p>}
{baseCsvInfo && !isLoading && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{baseCsvInfo.apiIndisponivel
          ? 'Contingência: a API de dados abertos do Compras.gov.br não respondeu, então esta pesquisa foi respondida pela base local CSV oficial. '
          : 'Pesquisa respondida pela base local CSV oficial. '}
        Última atualização da base de contingência: <strong>{baseCsvInfo.atualizadaEm ? new Date(baseCsvInfo.atualizadaEm).toLocaleDateString('pt-BR') : 'data não registrada'}</strong> (repositório oficial, atualização semanal aos sábados; atas dos dois últimos anos).
        Aceite de adesão vem da base; saldo e adesões autorizadas continuam sendo conferidos na API item a item quando ela responder.</p>}
        {buscaAmpla && !isLoading && <p role="status" className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">Busca ampla por especificação: {buscaAmpla.paginasVarridas} de {buscaAmpla.totalPaginasFonte} página(s) da fonte varridas{buscaAmpla.parcial ? ' — resultado parcial; refine os termos, o período ou informe PDM/CATMAT para varrer menos' : ''}.</p>}

        {/* Resultados */}
        <div id="resultados" className="scroll-mt-24">{items.length > 0 && (
          <div className="mt-6">
            <FilterPills filters={resultFilters} onChange={updateResultFilters} />
            <p role="status" className="mb-3 text-sm text-gray-600">
              {Object.values(brandStatus).filter(status => status === 'loading').length > 0
                ? `Consultando marcas: ${Object.values(brandStatus).filter(status => status !== 'loading').length} de ${items.length} itens. O filtro por marca pode ocultar itens enquanto a consulta não termina.`
                : 'Consulta de marcas concluída.'}
              {' '}Marca informada na compra correspondente; confirme na ata.{' '}
              {Object.values(brandStatus).filter(status => status === 'none' || status === 'ambiguous' || status === 'error').length > 0 && `${Object.values(brandStatus).filter(status => status === 'none' || status === 'ambiguous' || status === 'error').length} item(ns) sem marca confirmada; abra os detalhes para consultar novamente.`}
            </p>
            {viewMode === 'agrupado' && <p className="mb-3 text-xs text-gray-600">Na visão por ata, os itens ficam agrupados. Use Lista para ver a ordenação completa da página.</p>}
            <div className="mb-3" aria-live="polite">
              <p role="status" className="text-sm text-gray-600">
                {pendingBalanceKeys.size > 0
                  ? `Consultando aceite e saldo: ${balanceDone} de ${balanceTotal} itens. Itens em consulta aparecem como “consultando…” e ainda não estão confirmados.`
                  : 'Consulta de aceite e saldo concluída.'}
                {' '}{Object.values(balanceStatus).filter(status => status === 'error').length > 0 && `${Object.values(balanceStatus).filter(status => status === 'error').length} item(ns) sem saldo confirmado; abra os detalhes para tentar novamente.`}
              </p>
              {balanceTotal > 0 && (
                <div className="mt-1 h-2 w-full max-w-md overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={balanceTotal} aria-valuenow={balanceDone} aria-label="Progresso da consulta de aceite e saldo">
                  <div className="h-full bg-blue-800 transition-all" style={{ width: `${Math.round((balanceDone / balanceTotal) * 100)}%` }} />
                </div>
              )}
            </div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              {viewMode === 'agrupado' && <label className="flex items-center gap-2">
                <input type="checkbox" checked={filteredItems.length > 0 && visibleSelectedCount === filteredItems.length}
                  onChange={event => {
                    const next = { ...selectedItems };
                    filteredItems.forEach(item => { next[itemSelectionKey(item)] = event.target.checked; });
                    handleSelectionChange(next);
                  }} />
                Selecionar todos os {filteredItems.length} itens exibidos
              </label>}
              <div className={`flex gap-2 ${viewMode === 'lista' ? 'ml-auto' : ''}`}>
                <button type="button" aria-pressed={viewMode === 'agrupado'} onClick={() => updateViewMode('agrupado')} className="rounded border px-3 py-1 aria-pressed:bg-blue-100">Por ata</button>
                <button type="button" aria-pressed={viewMode === 'lista'} onClick={() => updateViewMode('lista')} className="rounded border px-3 py-1 aria-pressed:bg-blue-100">Lista</button>
              </div>
            </div>
            {selectedARPItems.length > visibleSelectedCount && (
              <p className="mb-3 text-sm text-amber-800">{selectedARPItems.length - visibleSelectedCount} item(ns) selecionado(s) estão ocultos pelos filtros e também serão incluídos.</p>
            )}
            {viewMode === 'agrupado' ? (
              <AtaGroupedResults
                items={filteredItems}
                selectedItems={selectedItems}
                onSelectionChange={handleSelectionChange}
                onOpenDetails={openItemDetails}
                balanceStatus={balanceStatus}
                brandStatus={brandStatus}
                referenceDate={referenceDate!}
              />
            ) : (
              <ResultsTable
                key={resultFilters.sort}
                items={filteredItems}
                selectedItems={selectedItems}
                onSelectionChange={handleSelectionChange}
                sheetType={sheetType}
                onOpenDetails={openItemDetails}
                balanceStatus={balanceStatus}
                brandStatus={brandStatus}
                referenceDate={referenceDate!}
              />
            )}
          </div>
        )}</div>
        <div id="exportar" className="scroll-mt-24">
          {selectedARPItems.length > 0 && <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Minha planilha ({selectedARPItems.length} itens)</h2>
            <p className="mt-1 text-sm text-slate-600">Confira os dados e informe a quantidade que seu órgão pretende solicitar. Esse valor será exportado como informação de planejamento, não como saldo confirmado.</p>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-[1100px] w-full border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>{['Ata', 'Órgão', 'Item', 'Descrição', 'Marca', 'Qtd. desejada', 'Valor unitário', 'Valor total', 'Fornecedor / CNPJ', 'Ações'].map(label => <th key={label} className="border-b border-slate-200 px-3 py-2">{label}</th>)}</tr>
                </thead>
                <tbody>
                  {selectedARPItems.map(item => {
                    const key = itemSelectionKey(item);
                    const quantity = item.quantidadeDesejadaAdesao;
                    const total = quantity === undefined ? undefined : quantity * item.valorUnitarioAta;
                    return <tr key={key} className="odd:bg-white even:bg-slate-50">
                      <td className="border-b border-slate-100 px-3 py-2 tabular-nums">{item.numeroAta || '—'}</td>
                      <td className="border-b border-slate-100 px-3 py-2">{item.uasg} — {item.orgaoNome || 'Órgão não informado'}</td>
                      <td className="border-b border-slate-100 px-3 py-2 tabular-nums">{item.numeroItem || '—'}</td>
                      <td className="max-w-xs border-b border-slate-100 px-3 py-2">{item.descricaoItem || 'Descrição não informada'}</td>
                      <td className="border-b border-slate-100 px-3 py-2">{item.marcaModelo || 'Não confirmada'}</td>
                      <td className="border-b border-slate-100 px-3 py-2"><input type="number" min="0" step="1" value={quantity ?? ''} aria-label={`Quantidade desejada para ${item.descricaoItem}`} onChange={event => {
                        const raw = event.target.value;
                        const parsed = raw === '' ? undefined : Number(raw);
                        const nextQuantity = parsed === undefined || !Number.isFinite(parsed) ? undefined : Math.max(0, Math.floor(parsed));
                        setSelectedRecords(previous => ({ ...previous, [key]: { ...(previous[key] || item), quantidadeDesejadaAdesao: nextQuantity } }));
                      }} className="w-24 rounded-md border border-slate-300 px-2 py-1 tabular-nums" /></td>
                      <td className="border-b border-slate-100 px-3 py-2 tabular-nums">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.valorUnitarioAta)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 tabular-nums">{total === undefined ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(total)}</td>
                      <td className="border-b border-slate-100 px-3 py-2">{item.nomeRazaoSocialFornecedor || 'Não informado'}{item.niFornecedor ? ` · ${item.niFornecedor}` : ''}</td>
                      <td className="border-b border-slate-100 px-3 py-2"><div className="flex gap-2 whitespace-nowrap">
                        <button type="button" className="text-blue-800 underline" onClick={() => openItemDetails(item)}>Detalhes</button>
                        <button type="button" className="text-rose-700 underline" onClick={() => setSelectedRecords(previous => { const next = { ...previous }; delete next[key]; return next; })}>Remover</button>
                      </div></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          </section>}
          <ExportButtons selectedItems={selectedARPItems} sheetType={sheetType} onWriteToSpreadsheet={handleWriteToSpreadsheet} connectedSpreadsheet={connectedSpreadsheet} isConnected={!!connectedSpreadsheet} onSheetTypeChange={setSheetType} onClearSelection={handleClearSelection} onImportItems={handleImportItems} />
        </div>

        {lastFilters && !isLoading && !error && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-700">
            <p>Página {pageInfo.pagina} de {Math.max(pageInfo.totalPaginas, 1)}. Ordenação, palavra-chave, validade e esfera são aplicadas apenas aos itens desta página.</p>
            <div className="flex gap-2">
              <button type="button" className="rounded border px-3 py-1 disabled:opacity-40" disabled={pageInfo.pagina <= 1} onClick={() => handleSearch({ ...lastFilters, pagina: pageInfo.pagina - 1 })}>Anterior</button>
              <button type="button" className="rounded border px-3 py-1 disabled:opacity-40" disabled={pageInfo.pagina >= pageInfo.totalPaginas} onClick={() => handleSearch({ ...lastFilters, pagina: pageInfo.pagina + 1 })}>Próxima</button>
            </div>
          </div>
        )}

        {lastFilters && filteredItems.length === 0 && !isLoading && !error && (
          <div className="mt-12 text-center py-12">
            <svg className="w-16 h-16 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <h3 className="text-lg font-medium text-gray-900 mb-1">Nenhum item encontrado com esses critérios</h3>
            <p className="mx-auto max-w-xl text-gray-600">Isso não quer dizer que não exista ata para o que você precisa. Tente um destes próximos passos:</p>
            <ul className="mx-auto mt-3 max-w-xl list-disc space-y-1 text-left text-sm text-gray-600">
              <li>Afrouxe os termos: remova especificações e deixe só o essencial (todos os termos precisam aparecer na descrição).</li>
              {/computador/i.test(lastFilters.palavraChave || '') && !/microcomputador/i.test(lastFilters.palavraChave || '') && (
                <li>As descrições oficiais costumam dizer <strong>microcomputador</strong>, não “computador”.{' '}
                  <button type="button" className="font-medium text-blue-800 underline" onClick={() => void handleSearch({ ...lastFilters, palavraChave: (lastFilters.palavraChave || '').replace(/computador/i, 'microcomputador'), pagina: 1 })}>
                    Pesquisar trocando para “microcomputador”
                  </button>
                </li>
              )}
              <li>Amplie a vigência em “Mais filtros” (atas mais antigas podem estar fora do período padrão).</li>
              <li>Desative “Somente órgãos que permitem adesão” para ver também os itens ainda não confirmados.</li>
              <li>{lastFilters.fonte === 'base-csv' ? 'Troque a fonte para a API em “Mais filtros”.' : 'Se o Portal estiver lento ou fora do ar, pesquise na base local CSV oficial em “Mais filtros”.'}</li>
              {pageInfo.pagina < pageInfo.totalPaginas && <li>O Portal tem outras páginas ainda não verificadas: clique em “Próxima” ou aumente os itens por página.</li>}
            </ul>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" className="rounded-lg border border-blue-800 px-4 py-2 text-sm font-medium text-blue-800 hover:bg-blue-50" onClick={() => updateResultFilters({ ...resultFilters, onlyAcceptsAdhesion: false, onlyAvailable: false })}>
                Mostrar também os não confirmados
              </button>
              <a href="#pesquisa" className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-medium text-white hover:bg-blue-900">Ajustar a pesquisa</a>
            </div>
          </div>
        )}

        {/* Loading state */}
        {isLoading && (
          <div className="mt-8 space-y-3 rounded-xl border bg-white p-4" aria-live="polite">
            <p role="status" className="text-sm font-medium text-gray-700">{slowSearch ? 'O Portal de Compras está demorando a responder. A consulta continua; aguarde ou cancele quando desejar.' : 'Consultando o Portal de Compras do Governo...'}</p>
            <button type="button" onClick={() => searchController.current?.abort()} className="rounded border px-3 py-2 text-sm">Cancelar pesquisa</button>
            {[1, 2, 3, 4].map(row => <div key={row} className="h-12 animate-pulse rounded-lg bg-gray-100" />)}
          </div>
        )}
      {duplicates && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="duplicados-titulo" onKeyDown={event => {
          if (event.key === 'Escape' && !resolvingDuplicates) setDuplicates(null);
        }}>
          <div ref={duplicatesDialogRef} className="max-h-[80vh] w-full max-w-lg overflow-auto rounded-xl bg-white p-6 shadow-xl">
            <h2 id="duplicados-titulo" className="text-lg font-semibold">Possíveis itens repetidos</h2>
            <p className="mt-2 text-sm text-gray-700">Encontramos o mesmo número de ata e item. Confira: atas de órgãos diferentes podem ter números iguais.</p>
            <ul className="my-4 max-h-48 overflow-auto rounded bg-gray-50 p-3 text-sm">
              {duplicates.map(duplicate => <li key={duplicate.index}>Ata {duplicate.numeroAta} — item {duplicate.numeroItem}</li>)}
            </ul>
            <p className="mb-4 text-xs text-gray-600">A verificação não impede alterações simultâneas por outras pessoas. Evite gravar ao mesmo tempo.</p>
            <div className="flex flex-wrap gap-2">
              <button disabled={resolvingDuplicates} onClick={() => void resolveDuplicates('skip')} className="rounded bg-blue-700 px-3 py-2 text-sm text-white disabled:opacity-50">Ignorar repetidos e inserir novos</button>
              <button disabled={resolvingDuplicates} onClick={() => void resolveDuplicates('include')} className="rounded border px-3 py-2 text-sm disabled:opacity-50">Inserir mesmo assim</button>
              <button disabled={resolvingDuplicates} onClick={() => setDuplicates(null)} className="rounded px-3 py-2 text-sm">Cancelar</button>
            </div>
          </div>
        </div>
      )}
      <SelectionBar items={selectedARPItems} referenceDate={referenceDate} onClear={handleClearSelection} />
      {confirmClearOpen && (
        <ConfirmDialog
          titulo="Limpar a seleção?"
          mensagem={`Os ${selectedARPItems.length} item(ns) selecionados serão removidos da cesta. A pesquisa e os resultados continuam na tela.`}
          rotuloConfirmar="Limpar seleção"
          onConfirm={() => { setSelectedRecords({}); setConfirmClearOpen(false); showToast('info', 'Seleção limpa. Os resultados da pesquisa continuam na tela.'); }}
          onCancel={() => setConfirmClearOpen(false)}
        />
      )}
      {showPicker && (
        <SpreadsheetPicker
          onSelect={handleSpreadsheetSelected}
          onClose={() => setShowPicker(false)}
          provider={session?.provider === 'azure-ad' ? 'azure-ad' : 'google'}
          onCreateStandardSheet={handleCreateStandardSheet}
        />
      )}
      <ItemDetailDrawer
        item={detailItem}
        onClose={closeItemDetails}
        uasgProprioOrgao={uasgOrgao}
        brandStatus={detailItem ? brandStatus[itemSelectionKey(detailItem)] : undefined}
        brandError={detailItem ? brandErrors[itemSelectionKey(detailItem)] : undefined}
        onRetryBrand={() => {
          if (!detailItem) return;
          if (!brandController.current || brandController.current.signal.aborted) brandController.current = new AbortController();
          void consultBrand(detailItem, brandController.current.signal);
        }}
        onUpdate={(updated) => {
          if (!detailItem) return;
          setItems(previous => previous.map(current => itemSelectionKey(current) === itemSelectionKey(detailItem) ? { ...current, ...updated } : current));
          setSelectedRecords(previous => { const key = itemSelectionKey(detailItem); return previous[key] ? { ...previous, [key]: { ...previous[key], ...updated } } : previous; });
          setDetailItem(previous => previous && itemSelectionKey(previous) === itemSelectionKey(detailItem) ? { ...previous, ...updated } : previous);
          if ('saldoAdesao' in updated) {
            const key = itemSelectionKey(detailItem);
            setBalanceStatus(previous => ({ ...previous, [key]: updated.saldoAdesao ? 'done' : 'error' }));
          }
        }}
      />
    </div>
  );
}