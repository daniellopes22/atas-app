'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { usePathname } from 'next/navigation';
import { CheckCircle2, FileSpreadsheet, LoaderCircle, LogOut, Power, RefreshCw, Search } from 'lucide-react';

interface ApiStatus {
  google: boolean | null;
  microsoft: boolean | null;
  localMode: boolean | null;
  referenceDate: string | null;
  error: string | null;
}

interface DashboardContextValue {
  setSelectedCount: (count: number) => void;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboardShell() {
  const context = useContext(DashboardContext);
  if (!context) throw new Error('useDashboardShell deve ser usado dentro do DashboardShell.');
  return context;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function formatReferenceDate(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Data de referência indisponível';
  return `Referência ${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [selectedCount, setSelectedCount] = useState(0);
  const [activeTab, setActiveTab] = useState<'pesquisa' | 'planilha'>('pesquisa');
  const [status, setStatus] = useState<ApiStatus>({
    google: null,
    microsoft: null,
    localMode: null,
    referenceDate: null,
    error: null,
  });
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [shutdownError, setShutdownError] = useState('');
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const [shutdownDone, setShutdownDone] = useState(false);

  const loadStatus = useCallback(async (): Promise<ApiStatus> => {
    const results = await Promise.allSettled([
      fetch('/api/connection-status', { cache: 'no-store' }).then(async response => {
        if (!response.ok) throw new Error('Não foi possível consultar a disponibilidade das planilhas online.');
        return response.json() as Promise<unknown>;
      }),
      fetch('/api/local-mode', { cache: 'no-store' }).then(async response => {
        if (!response.ok) throw new Error('Não foi possível identificar o modo de execução.');
        return response.json() as Promise<unknown>;
      }),
      fetch('/api/data-referencia', { cache: 'no-store' }).then(async response => {
        if (!response.ok) throw new Error('Não foi possível confirmar a data de referência.');
        return response.json() as Promise<unknown>;
      }),
    ]);

    const errors: string[] = [];
    const connection = results[0];
    const localMode = results[1];
    const referenceDate = results[2];
    let google: boolean | null = null;
    let microsoft: boolean | null = null;
    let local: boolean | null = null;
    let date: string | null = null;

    if (connection.status === 'fulfilled' && isRecord(connection.value) &&
      typeof connection.value.google === 'boolean' && typeof connection.value.microsoft === 'boolean') {
      google = connection.value.google;
      microsoft = connection.value.microsoft;
    } else {
      errors.push(connection.status === 'rejected' && connection.reason instanceof Error
        ? connection.reason.message
        : 'A disponibilidade das planilhas online está indisponível.');
    }

    if (localMode.status === 'fulfilled' && isRecord(localMode.value) && typeof localMode.value.enabled === 'boolean') {
      local = localMode.value.enabled;
    } else {
      errors.push(localMode.status === 'rejected' && localMode.reason instanceof Error
        ? localMode.reason.message
        : 'O modo de execução está indisponível.');
    }

    if (referenceDate.status === 'fulfilled' && isRecord(referenceDate.value) && typeof referenceDate.value.data === 'string') {
      date = referenceDate.value.data;
    } else {
      errors.push(referenceDate.status === 'rejected' && referenceDate.reason instanceof Error
        ? referenceDate.reason.message
        : 'A data de referência está indisponível.');
    }

    return { google, microsoft, localMode: local, referenceDate: date, error: errors.length ? errors.join(' ') : null };
  }, []);

  useEffect(() => {
    let active = true;
    void loadStatus().then(nextStatus => {
      if (active) {
        setStatus(nextStatus);
        setIsRefreshing(false);
      }
    });
    return () => { active = false; };
  }, [loadStatus]);

  const refreshStatus = useCallback(() => {
    setIsRefreshing(true);
    void loadStatus().then(setStatus).finally(() => setIsRefreshing(false));
  }, [loadStatus]);

  useEffect(() => {
    const syncTab = () => setActiveTab(window.location.hash === '#exportar' ? 'planilha' : 'pesquisa');
    syncTab();
    window.addEventListener('hashchange', syncTab);
    return () => window.removeEventListener('hashchange', syncTab);
  }, [pathname]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShutdownOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, []);

  const openTab = (tab: 'pesquisa' | 'planilha') => {
    setActiveTab(tab);
    window.requestAnimationFrame(() => {
      document.getElementById(tab === 'pesquisa' ? 'pesquisa' : 'exportar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const encerrarSistema = async () => {
    setIsShuttingDown(true);
    setShutdownError('');
    try {
      const response = await fetch('/api/system/shutdown', { method: 'POST' });
      if (!response.ok) {
        const data: unknown = await response.json().catch(() => null);
        const message = isRecord(data) && typeof data.error === 'string'
          ? data.error
          : 'Não foi possível encerrar o sistema.';
        throw new Error(message);
      }
      setShutdownOpen(false);
      setShutdownDone(true);
    } catch (error) {
      setShutdownError(error instanceof Error ? error.message : 'Não foi possível encerrar o sistema.');
      setIsShuttingDown(false);
    }
  };

  if (shutdownDone) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-10">
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-700" aria-hidden="true" />
          <h1 className="mt-5 text-2xl font-semibold text-slate-900">Sistema encerrado com segurança</h1>
          <p className="mt-3 text-base leading-7 text-slate-600">O servidor em segundo plano foi finalizado. Você já pode fechar esta aba do navegador.</p>
        </section>
      </main>
    );
  }

  const connectionReady = status.google === true || status.microsoft === true;
  const statusLabel = status.localMode === true
    ? 'Modo Local'
    : status.google === null && status.microsoft === null
      ? 'Status indisponível'
      : connectionReady
        ? 'Conectado'
        : 'Planilhas não configuradas';

  return (
    <DashboardContext.Provider value={{ setSelectedCount }}>
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur">
        <div aria-hidden="true" className="h-1 bg-[linear-gradient(90deg,#1351b4_0_55%,#168821_55%_80%,#ffcd07_80%_100%)]" />
          <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8">
            <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 py-3">
              <a href="/buscar#pesquisa" onClick={() => openTab('pesquisa')} className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-800 text-white">
                  <FileSpreadsheet className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold text-slate-900">Pesquisa de Atas</span>
                  <span className="hidden text-xs text-slate-500 sm:block">Compras públicas</span>
                </span>
              </a>

              <nav aria-label="Etapas do trabalho" className="order-3 flex w-full gap-2 overflow-x-auto sm:order-none sm:w-auto">
                <a
                  href="#pesquisa"
                  onClick={() => openTab('pesquisa')}
                  aria-current={activeTab === 'pesquisa' ? 'step' : undefined}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${activeTab === 'pesquisa' ? 'bg-blue-800 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'}`}
                >
                  <Search className="h-4 w-4" />
                  <span>1. Pesquisar Atas e Itens</span>
                </a>
                <a
                  href="#exportar"
                  onClick={() => openTab('planilha')}
                  aria-current={activeTab === 'planilha' ? 'step' : undefined}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${activeTab === 'planilha' ? 'bg-emerald-700 text-white shadow-sm' : 'text-slate-700 hover:bg-emerald-50'}`}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>2. Minha Planilha</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${activeTab === 'planilha' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-900'}`}>{selectedCount}</span>
                </a>
              </nav>

              <div className="ml-auto flex items-center gap-2">
                <div className="hidden items-center gap-2 rounded-full bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 md:flex" title={status.error || undefined}>
                  <span className={`h-2 w-2 rounded-full ${status.localMode === true || connectionReady ? 'bg-emerald-500' : status.error ? 'bg-amber-500' : 'bg-slate-400'}`} aria-hidden="true" />
                  {statusLabel}
                </div>
                <span className="hidden text-xs text-slate-500 xl:block">{formatReferenceDate(status.referenceDate)}</span>
                {session && (
                  <button type="button" onClick={() => signOut({ callbackUrl: status.localMode ? '/buscar' : '/login' })} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100" title="Sair da conta">
                    <LogOut className="h-4 w-4" /><span>Sair</span>
                  </button>
                )}
                {status.localMode === true && (
                  <button type="button" onClick={() => setShutdownOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-rose-200 px-3 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50" title="Encerra o servidor local">
                    <Power className="h-4 w-4" /><span className="hidden sm:inline">Encerrar Sistema</span>
                  </button>
                )}
                <button type="button" onClick={() => void refreshStatus()} disabled={isRefreshing} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50" title="Atualizar status do sistema">
                  {isRefreshing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  <span>{isRefreshing ? 'Atualizando' : 'Atualizar'}</span>
                </button>
              </div>
            </div>
            {status.error && <p role="status" className="pb-2 text-xs text-amber-800">{status.error}</p>}
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      {shutdownOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-labelledby="shutdown-title">
          <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-700"><Power className="h-5 w-5" /></div>
            <h2 id="shutdown-title" className="mt-4 text-lg font-semibold text-slate-900">Deseja encerrar o Pesquisa de Atas?</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Isso fechará o sistema em segundo plano. Certifique-se de que você já salvou sua planilha antes de sair.</p>
            {shutdownError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{shutdownError}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" disabled={isShuttingDown} onClick={() => setShutdownOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancelar</button>
              <button type="button" disabled={isShuttingDown} onClick={() => void encerrarSistema()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50">
                {isShuttingDown && <LoaderCircle className="h-4 w-4 animate-spin" />}
                {isShuttingDown ? 'Encerrando...' : 'Sim, encerrar agora'}
              </button>
            </div>
          </section>
        </div>
      )}
    </DashboardContext.Provider>
  );
}
