import { afterEach, describe, expect, it, vi } from 'vitest';
import { buscarAtas, isDesktopApp } from '../src/lib/desktop';
import type { SearchFilters } from '../src/types';

const filtros: SearchFilters = { esfera: ['F'], apenasVigentesHoje: true, fonte: 'base-csv', palavraChave: 'computador' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('roteamento de busca do aplicativo de mesa', () => {
  it('fora do Tauri usa a rota web', async () => {
    vi.stubGlobal('window', {});
    expect(isDesktopApp()).toBe(false);
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ items: [], referenceDate: '2026-12-26' }), { status: 200 }));
    const resultado = await buscarAtas(filtros, '2026-12-26', undefined, fetchFn as typeof fetch);
    expect(fetchFn).toHaveBeenCalledWith('/api/atas/buscar', expect.objectContaining({ method: 'POST' }));
    expect(resultado.referenceDate).toBe('2026-12-26');
  });

  it('dentro do Tauri com base local usa o comando buscar_local', async () => {
    const invoke = vi.fn(async () => ({ items: [{ descricaoItem: 'MICROCOMPUTADOR' }], totalRegistros: 1, referenceDate: '2026-12-26', fonte: 'base-csv' }));
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } });
    const fetchFn = vi.fn();
    const resultado = await buscarAtas(filtros, '2026-12-26', undefined, fetchFn as unknown as typeof fetch);
    expect(invoke).toHaveBeenCalledWith('buscar_local', { filtros: { ...filtros, hoje: '2026-12-26' } });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(resultado.totalRegistros).toBe(1);
  });

  it('erro do comando local vira linguagem de agente, sem trocar de fonte em silêncio', async () => {
    const invoke = vi.fn(async () => { throw new Error('A base local ainda não foi preparada neste computador.'); });
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } });
    const fetchFn = vi.fn();
    await expect(buscarAtas(filtros, '2026-12-26', undefined, fetchFn as unknown as typeof fetch))
      .rejects.toThrow(/base local do aplicativo[\s\S]*pesquisar pela API/);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
