/**
 * Lista de permissão opcional de login, configurada por ambiente:
 * - AUTH_ALLOWED_EMAILS: e-mails separados por vírgula;
 * - AUTH_ALLOWED_EMAIL_DOMAINS: domínios separados por vírgula (ex.: ufrrj.br).
 * Sem nenhuma das duas, qualquer conta Google/Microsoft pode entrar (padrão
 * atual, pensado para uso local/pessoal). Em hospedagem institucional,
 * configure pelo menos uma das listas.
 */
export function isEmailAllowed(
  email: string | null | undefined,
  allowedEmails = process.env.AUTH_ALLOWED_EMAILS,
  allowedDomains = process.env.AUTH_ALLOWED_EMAIL_DOMAINS,
): boolean {
  const emails = (allowedEmails || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const domains = (allowedDomains || '').split(',').map(value => value.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  if (emails.length === 0 && domains.length === 0) return true;
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return false;
  if (emails.includes(normalized)) return true;
  const domain = normalized.split('@').pop() || '';
  return domains.includes(domain);
}
