/**
 * @module lib/requestLimiter
 * Limitador de simultaneidade das chamadas às fontes oficiais.
 */
export class RequestQueueFullError extends Error {
  readonly status = 429;
  constructor() {
    super('Muitas consultas em andamento. Aguarde e tente novamente.');
    this.name = 'RequestQueueFullError';
  }
}

export function createRequestLimiter(limit: number, maxQueue = 200) {
  let active = 0;
  const waiters: Array<() => void> = [];

  return async function withSlot<T>(request: () => Promise<T>): Promise<T> {
    if (active >= limit) {
      if (waiters.length >= maxQueue) throw new RequestQueueFullError();
      await new Promise<void>(resolve => waiters.push(resolve));
    } else {
      active++;
    }
    try {
      return await request();
    } finally {
      const next = waiters.shift();
      if (next) next();
      else active--;
    }
  };
}
