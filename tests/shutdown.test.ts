import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/system/shutdown/route';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('encerramento local', () => {
  const request = (host: string, origin: string) => new NextRequest('http://localhost:3000/api/system/shutdown', {
    method: 'POST', headers: { host, origin },
  });

  it('rejeita execução sem o modo portátil e origens externas', async () => {
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    vi.stubEnv('ATAS_DESKTOP_ALLOW_SHUTDOWN', '');
    vi.stubEnv('HOSTNAME', '127.0.0.1');
    expect((await POST(request('localhost:3000', 'http://localhost:3000'))).status).toBe(403);
    vi.stubEnv('ATAS_DESKTOP_ALLOW_SHUTDOWN', '1');
    expect((await POST(request('localhost:3000', 'https://outro.example'))).status).toBe(403);
    expect((await POST(request('outro.example:3000', 'http://localhost:3000'))).status).toBe(403);
    vi.stubEnv('HOSTNAME', '0.0.0.0');
    expect((await POST(request('localhost:3000', 'http://localhost:3000'))).status).toBe(403);
  });

  it('aceita somente o aplicativo local configurado e agenda o encerramento', async () => {
    vi.useFakeTimers();
    vi.stubEnv('ATAS_DESKTOP_LOCAL_ONLY', '1');
    vi.stubEnv('ATAS_DESKTOP_ALLOW_SHUTDOWN', '1');
    vi.stubEnv('HOSTNAME', '127.0.0.1');
    expect((await POST(request('localhost:3000', 'http://localhost:3000'))).status).toBe(200);
    expect(vi.getTimerCount()).toBe(1);
    vi.clearAllTimers();
  });
});
