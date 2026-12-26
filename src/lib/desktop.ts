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
