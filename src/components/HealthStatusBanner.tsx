'use client';

import { useEffect, useState } from 'react';

interface HealthResponse {
  sources?: {
    comprasGov?: { status?: string };
    brasilApi?: { status?: string };
  };
}

export default function HealthStatusBanner() {
  const [message, setMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const data = await response.json() as HealthResponse;
        const unavailable = [
          data.sources?.comprasGov?.status !== 'operational' ? 'Portal de Compras' : '',
          data.sources?.brasilApi?.status !== 'operational' ? 'dados cadastrais do fornecedor' : '',
        ].filter(Boolean);
        if (!response.ok || unavailable.length) {
          setMessage(unavailable.length
            ? `Consulta temporariamente indisponível: ${unavailable.join(' e ')}. Você pode continuar usando as demais funções.`
            : 'Não foi possível confirmar a disponibilidade das fontes externas. Tente novamente mais tarde.');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMessage('Não foi possível confirmar a disponibilidade das fontes externas. Tente novamente mais tarde.');
        }
      });
    return () => controller.abort();
  }, []);

  if (!message) return null;
  return <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">{message}</div>;
}
