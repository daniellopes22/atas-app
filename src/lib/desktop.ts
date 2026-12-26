/**
 * @module lib/desktop
 * Ponte com o aplicativo de mesa (Tauri 2). No navegador comum, todas as
 * funções degradam para o comportamento web atual; dentro do Tauri,
 * comandos locais substituem as rotas do servidor (docs/MIGRACAO-TAURI.md).
 */

interface TauriGlobal {
  core?: { invoke: <T>(comando: string, args?: Record<string, unknown>) => Promise<T> };
}

function tauriGlobal(): TauriGlobal | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null;
}

/** Verdadeiro quando a interface roda dentro do aplicativo de mesa. */
export function isDesktopApp(): boolean {
  return tauriGlobal() !== null;
}

/** Invoca um comando local do núcleo Tauri; `null` fora do aplicativo. */
export async function invokeDesktop<T>(comando: string, args?: Record<string, unknown>): Promise<T | null> {
  const tauri = tauriGlobal();
  if (!tauri?.core) return null;
  return tauri.core.invoke<T>(comando, args);
}

import type { ARPItem, SearchFilters } from '@/types';

/** Resultado da busca, no formato devolvido pela rota web e pelo comando local. */
export interface ResultadoBusca {
  items: ARPItem[];
  totalRegistros: number;
  totalPaginas: number;
  paginasNavegaveis: number;
  paginasRestantes: number;
  pagina: number;
  esferaNaoConfirmada: number;
  fonte?: string;
  fonteDetalhe?: string;
  sinonimosAplicados?: string[];
  baseCsv?: { atualizadaEm: string | null; itensVigentes: number; [chave: string]: unknown };
  apiIndisponivel?: boolean;
  buscaAmpla?: { paginasVarridas: number; totalPaginasFonte: number; parcial: boolean } | null;
  referenceDate: string;
}

/**
 * Busca de atas com roteamento por ambiente:
 * - aplicativo de mesa + fonte base local: comando local `buscar_local`
 *   sobre o índice SQLite (fase 3), sem servidor;
 * - demais casos: rota web atual, que também cobre a contingência.
 * Erro do comando local vira mensagem em linguagem de agente, sem cair
 * silenciosamente para outra fonte.
 */
export async function buscarAtas(
  filters: SearchFilters,
  hoje: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch,
): Promise<ResultadoBusca> {
  if (isDesktopApp() && filters.fonte === 'base-csv') {
    try {
      const resultado = await invokeDesktop<ResultadoBusca>('buscar_local', {
        filtros: { ...filters, hoje },
      });
      if (resultado) return resultado;
    } catch (error) {
      const detalhe = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Não foi possível pesquisar na base local do aplicativo. ${detalhe} Você ainda pode pesquisar pela API desmarcando a base local em Mais filtros.`,
      );
    }
  }
  const response = await fetchFn('/api/atas/buscar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(filters),
    signal,
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error || 'Erro ao buscar itens');
  }
  return response.json() as Promise<ResultadoBusca>;
}

/** Resultado da gravação de planilha local pelo núcleo de mesa. */
export interface GravacaoPlanilhaLocal {
  caminho: string;
  backup: string | null;
}

/** Converte um Blob em base64 para atravessar a ponte com o núcleo local. */
export async function blobParaBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binario = '';
  const lote = 0x8000;
  for (let i = 0; i < bytes.length; i += lote) {
    binario += String.fromCharCode(...bytes.subarray(i, i + lote));
  }
  return btoa(binario);
}

/** Converte base64 do núcleo local de volta em ArrayBuffer. */
export function base64ParaArrayBuffer(base64: string): ArrayBuffer {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes.buffer;
}

function erroPlanilhaLocal(error: unknown): Error {
  const detalhe = error instanceof Error ? error.message : String(error);
  return new Error(`${detalhe} Sua seleção continua intacta; você ainda pode baixar o arquivo ou copiar para colar.`);
}

/** Diálogo nativo de abrir planilha; `null` se o usuário cancelar. */
export async function escolherPlanilhaAbrir(): Promise<string | null> {
  try {
    return await invokeDesktop<string | null>('escolher_planilha_abrir');
  } catch (error) {
    throw erroPlanilhaLocal(error);
  }
}

/** Diálogo nativo de salvar planilha no caminho indicado; `null` se cancelar. */
export async function escolherPlanilhaSalvar(nomeSugerido: string): Promise<string | null> {
  try {
    return await invokeDesktop<string | null>('escolher_planilha_salvar', { nomeSugerido });
  } catch (error) {
    throw erroPlanilhaLocal(error);
  }
}

/** Lê a planilha do caminho indicado pelo usuário. */
export async function lerPlanilhaLocal(caminho: string): Promise<ArrayBuffer> {
  try {
    const base64 = await invokeDesktop<string>('ler_planilha_local', { caminho });
    if (!base64) throw new Error('Não foi possível abrir a planilha indicada.');
    return base64ParaArrayBuffer(base64);
  } catch (error) {
    throw erroPlanilhaLocal(error);
  }
}

/**
 * Grava direto no caminho indicado, com cópia de segurança do arquivo
 * existente e escrita atômica no núcleo local (fase 4).
 */
export async function gravarPlanilhaLocal(
  caminho: string,
  conteudo: Blob,
  criarBackup = true,
): Promise<GravacaoPlanilhaLocal> {
  try {
    const resultado = await invokeDesktop<GravacaoPlanilhaLocal>('gravar_planilha_local', {
      caminho,
      conteudoBase64: await blobParaBase64(conteudo),
      criarBackup,
    });
    if (!resultado) throw new Error('Não foi possível gravar a planilha indicada.');
    return resultado;
  } catch (error) {
    throw erroPlanilhaLocal(error);
  }
}
