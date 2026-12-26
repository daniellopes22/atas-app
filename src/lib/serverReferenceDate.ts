/**
 * @module lib/serverReferenceDate
 * Data de referência confirmada no servidor.
 */
import axios from 'axios';
import { randomUUID } from 'node:crypto';
import { dateFromHttpHeader } from '@/lib/referenceDate';

export async function getReferenceDate(signal?: AbortSignal): Promise<string> {
  try {
    const response = await axios.head('https://dadosabertos.compras.gov.br/v3/api-docs', {
      params: { consultaData: randomUUID() },
      headers: { 'Cache-Control': 'no-cache, no-store' },
      timeout: 15_000,
      signal,
    });
    const header = response.headers.date;
    if (typeof header !== 'string') throw new Error('Cabeçalho de data ausente.');
    return dateFromHttpHeader(header);
  } catch (error) {
    console.error('Não foi possível obter a data do Portal de Compras:', error);
    throw new Error('Não foi possível confirmar a data atual no Portal de Compras. Verifique a conexão e tente novamente. Se a data do computador estiver muito errada, conexões seguras também podem falhar.');
  }
}
