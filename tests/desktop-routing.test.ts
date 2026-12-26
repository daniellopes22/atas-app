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

import { base64ParaArrayBuffer, blobParaBase64, escolherPlanilhaSalvar, gravarPlanilhaLocal, lerPlanilhaLocal } from '../src/lib/desktop';

describe('planilha local do aplicativo de mesa (fase 4)', () => {
  it('base64 vai e volta sem perder bytes', async () => {
    const blob = new Blob([new Uint8Array([0, 1, 2, 250, 251, 252])]);
    const base64 = await blobParaBase64(blob);
    expect([...new Uint8Array(base64ParaArrayBuffer(base64))]).toEqual([0, 1, 2, 250, 251, 252]);
  });

  it('grava pelo comando local com cópia de segurança pedida', async () => {
    const invoke = vi.fn(async (comando: string) =>
      comando === 'gravar_planilha_local' ? { caminho: 'C:/atas/minha.xlsx', backup: 'C:/atas/minha.xlsx.bak-1' } : null);
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } });
    const resultado = await gravarPlanilhaLocal('C:/atas/minha.xlsx', new Blob(['planilha']));
    expect(invoke).toHaveBeenCalledWith('gravar_planilha_local', expect.objectContaining({
      caminho: 'C:/atas/minha.xlsx', criarBackup: true,
    }));
    expect(resultado.backup).toContain('.bak-');
  });

  it('cancelar o diálogo devolve null sem erro', async () => {
    const invoke = vi.fn(async () => null);
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } });
    await expect(escolherPlanilhaSalvar('atas.xlsx')).resolves.toBeNull();
  });

  it('arquivo bloqueado vira linguagem de agente com próximo passo', async () => {
    const invoke = vi.fn(async () => { throw new Error('A planilha parece estar aberta no Excel. Feche o arquivo e tente de novo; nada foi alterado.'); });
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } });
    await expect(lerPlanilhaLocal('C:/atas/minha.xlsx')).rejects.toThrow(/aberta no Excel[\s\S]*seleção continua intacta/);
  });
});
