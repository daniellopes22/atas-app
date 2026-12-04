export function createRequestLimiter(limit: number) {
  let active = 0;
  const waiters: Array<() => void> = [];

  return async function withSlot<T>(request: () => Promise<T>): Promise<T> {
    if (active >= limit) {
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
