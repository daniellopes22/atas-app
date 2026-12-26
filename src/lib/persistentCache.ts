/**
 * @module lib/persistentCache
 * Cache persistente em disco com TTL para respostas das fontes oficiais.
 */
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const memory = new Map<string, CacheEntry<unknown>>();
const maxMemoryEntries = 1000;

export function appCacheRoot(): string {
  const root = process.env.LOCALAPPDATA || process.env.TEMP || tmpdir();
  return join(root, 'atas-app', 'cache');
}

function cachePath(namespace: string, key: string): string {
  if (!/^[a-z0-9-]{1,40}$/i.test(namespace)) throw new Error('Nome de cache inválido.');
  const filename = createHash('sha256').update(key).digest('hex') + '.json';
  return join(appCacheRoot(), namespace, filename);
}

function remember<T>(key: string, entry: CacheEntry<T>): void {
  if (memory.size >= maxMemoryEntries && !memory.has(key)) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  memory.set(key, entry);
}

export async function readPersistentCacheEntry<T>(
  namespace: string,
  key: string,
): Promise<{ value: T; expiresAt: number } | null> {
  const memoryKey = `${namespace}:${key}`;
  const cached = memory.get(memoryKey);
  if (cached && cached.expiresAt > Date.now()) return { value: cached.value as T, expiresAt: cached.expiresAt };
  memory.delete(memoryKey);

  if (process.env.VERCEL === '1') return null;
  try {
    const raw = JSON.parse(await readFile(cachePath(namespace, key), 'utf8')) as Partial<CacheEntry<T>>;
    if (typeof raw.expiresAt !== 'number' || raw.expiresAt <= Date.now() || !('value' in raw)) return null;
    const entry = { expiresAt: raw.expiresAt, value: raw.value as T };
    remember(memoryKey, entry);
    return entry;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn(`Não foi possível ler o cache local (${namespace}):`, error);
    }
    return null;
  }
}

export async function readPersistentCache<T>(namespace: string, key: string): Promise<T | null> {
  return (await readPersistentCacheEntry<T>(namespace, key))?.value ?? null;
}

export async function writePersistentCache<T>(namespace: string, key: string, value: T, ttlMs: number): Promise<void> {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new Error('Prazo de cache inválido.');
  const memoryKey = `${namespace}:${key}`;
  const entry: CacheEntry<T> = { expiresAt: Date.now() + ttlMs, value };
  remember(memoryKey, entry);
  if (process.env.VERCEL === '1') return;

  try {
    const path = cachePath(namespace, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(entry), 'utf8');
  } catch (error) {
    console.warn(`Não foi possível gravar o cache local (${namespace}):`, error);
  }
}

export async function getCacheStorageStatus(): Promise<{ mode: 'memory' | 'memory-and-disk'; available: boolean }> {
  if (process.env.VERCEL === '1') return { mode: 'memory', available: true };
  try {
    await mkdir(appCacheRoot(), { recursive: true });
    await access(appCacheRoot(), constants.R_OK | constants.W_OK);
    return { mode: 'memory-and-disk', available: true };
  } catch (error) {
    console.warn('O armazenamento local de cache não está disponível:', error);
    return { mode: 'memory-and-disk', available: false };
  }
}
