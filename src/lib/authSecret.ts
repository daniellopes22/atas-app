/**
 * @module lib/authSecret
 * Segredo de autenticação do NextAuth e sua validação em produção.
 */
import { randomBytes } from 'node:crypto';

let temporarySecret: string | undefined;
let warned = false;

export function getAuthSecret(): string {
  const configured = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (configured) return configured;

  const building = process.env.NEXT_PHASE === 'phase-production-build';
  const localDesktop = process.env.ATAS_DESKTOP_LOCAL_ONLY === '1';
  if (process.env.NODE_ENV === 'production' && !building && !localDesktop) {
    throw new Error('Configure AUTH_SECRET ou NEXTAUTH_SECRET antes de iniciar a aplicação hospedada.');
  }

  temporarySecret ??= randomBytes(32).toString('base64');
  if (!building && !warned) {
    console.warn('Uma chave temporária foi criada para esta execução; as sessões serão encerradas ao reiniciar.');
    warned = true;
  }
  return temporarySecret;
}
