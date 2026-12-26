/**
 * Proteções de fronteira HTTP: limite de tamanho do corpo JSON, limite de
 * requisições por IP e conferência de Origin em rotas que escrevem.
 */
export class HttpGuardError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'HttpGuardError';
  }
}

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

export async function readJsonBody(request: Request, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<unknown> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpGuardError('Requisição grande demais.', 413);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new HttpGuardError('Requisição grande demais.', 413);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpGuardError('Corpo da requisição inválido.', 400);
  }
}

const buckets = new Map<string, { windowStart: number; count: number }>();

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip') || 'local';
}

/** Lança HttpGuardError 429 quando o IP excede o limite na janela de 1 minuto. */
export function enforceRateLimit(request: Request, bucket: string, limitPerMinute: number): void {
  const now = Date.now();
  const key = `${bucket}:${clientKey(request)}`;
  const entry = buckets.get(key);
  if (!entry || now - entry.windowStart >= 60_000) {
    if (buckets.size >= 10_000) {
      for (const [oldKey, old] of buckets) {
        if (now - old.windowStart >= 60_000) buckets.delete(oldKey);
      }
    }
    buckets.set(key, { windowStart: now, count: 1 });
    return;
  }
  entry.count++;
  if (entry.count > limitPerMinute) {
    throw new HttpGuardError('Muitas requisições. Aguarde um minuto e tente novamente.', 429);
  }
}

/** Recusa POST de escrita vindo de outra origem (defesa CSRF complementar ao SameSite). */
export function enforceSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (!origin) return;
  const host = request.headers.get('host');
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpGuardError('Origem inválida.', 403);
  }
  if (!host || originHost !== host) {
    throw new HttpGuardError('Origem não autorizada.', 403);
  }
}
