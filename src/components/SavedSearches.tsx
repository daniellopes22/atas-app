/**
 * @module components/SavedSearches
 * Buscas salvas do agente: salvar com nome, reabrir com um clique e excluir.
 * Persistência local (localStorage); guarda só os filtros digitados.
 */
'use client';

import { useEffect, useState } from 'react';
import type { SearchFilters } from '@/types';
import {
  SAVED_SEARCHES_STORAGE_KEY,
  parseSavedSearches,
  removeSavedSearch,
  serializeSavedSearches,
  suggestSearchName,
  upsertSavedSearch,
  type BuscaSalva,
} from '@/lib/buscasSalvas';
import { Bookmark, BookmarkPlus, Trash2 } from 'lucide-react';

export function SavedSearches({ currentFilters, onOpen }: {
  /** Filtros da última pesquisa executada; null antes da primeira. */
  currentFilters: SearchFilters | null;
  onOpen: (filters: SearchFilters) => void;
}) {
  const [searches, setSearches] = useState<BuscaSalva[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setSearches(parseSavedSearches(window.localStorage.getItem(SAVED_SEARCHES_STORAGE_KEY)));
      } catch {
        setError('Não foi possível ler as buscas salvas neste navegador.');
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const persist = (next: BuscaSalva[]) => {
    setSearches(next);
    try {
      window.localStorage.setItem(SAVED_SEARCHES_STORAGE_KEY, serializeSavedSearches(next));
      setError('');
    } catch {
      setError('Não foi possível salvar neste navegador. A busca continua funcionando; só não fica guardada.');
    }
  };

  const save = () => {
    if (!currentFilters) return;
    persist(upsertSavedSearch(searches, name, currentFilters, new Date().toISOString()));
    setName('');
  };

  if (!currentFilters && searches.length === 0) return null;

  return (
    <section aria-labelledby="buscas-salvas-titulo" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 id="buscas-salvas-titulo" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Bookmark className="h-4 w-4 text-blue-800" aria-hidden="true" /> Minhas buscas salvas
      </h2>
      {searches.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {searches.map(search => (
            <li key={search.id} className="flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 py-1 pl-3 pr-1 text-sm">
              <button type="button" onClick={() => onOpen(search.filtros)} className="font-medium text-blue-900 hover:underline" title="Reabrir esta busca">
                {search.nome}
              </button>
              <button
                type="button"
                onClick={() => persist(removeSavedSearch(searches, search.id))}
                aria-label={`Excluir busca salva ${search.nome}`}
                className="rounded-full p-1 text-slate-500 hover:bg-blue-100 hover:text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-600">Nenhuma busca salva ainda. Salve a pesquisa atual para reabrir com um clique na próxima vez.</p>
      )}
      {currentFilters && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="nome-busca-salva">Nome da busca</label>
          <input
            id="nome-busca-salva"
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder={suggestSearchName(currentFilters)}
            maxLength={80}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm sm:max-w-xs"
          />
          <button type="button" onClick={save} className="flex items-center gap-2 rounded-lg border border-blue-800 px-3 py-2 text-sm font-medium text-blue-800 hover:bg-blue-50">
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" /> Salvar busca atual
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
    </section>
  );
}
