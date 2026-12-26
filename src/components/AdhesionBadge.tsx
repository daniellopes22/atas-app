import type { ARPItem } from '@/types';

/**
 * Resumo das três respostas centrais do aplicativo para um item:
 * o órgão permite adesão, qual o quantitativo remanescente e se já há
 * adesões autorizadas. Informação ausente nunca vira confirmação.
 */
export function AdhesionBadge({ item, state }: {
  item: ARPItem;
  state?: 'loading' | 'done' | 'error';
}) {
  const saldo = item.saldoAdesao;
  if (!saldo) {
    return (
      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
        {state === 'loading' ? 'Consultando adesão...' : 'Aceite e saldo não confirmados'}
      </span>
    );
  }
  const confirmado = saldo.statusValidacao !== 'fallback_teto_legal' &&
    saldo.quantidadeAceitaCompleta !== false;
  const aceite = saldo.aceitaAdesao === true
    ? 'Permite adesão'
    : saldo.aceitaAdesao === false
      ? 'Não permite adesão'
      : 'Aceite não confirmado';
  const remanescente = confirmado
    ? `Remanescente: ${saldo.saldoDisponivelOrgao}`
    : 'Remanescente não confirmado';
  const autorizadas = !confirmado
    ? 'Autorizadas não confirmadas'
    : (saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada) > 0
      ? `Adesões autorizadas: ${saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada}`
      : 'Sem adesões autorizadas';
  const tone = saldo.aceitaAdesao === false || (confirmado && saldo.saldoDisponivelOrgao <= 0)
    ? 'bg-rose-100 text-rose-800'
    : !confirmado || saldo.aceitaAdesao === undefined
      ? 'bg-amber-100 text-amber-900'
      : 'bg-emerald-100 text-emerald-900';
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs ${tone}`}>
      {aceite} · {remanescente} · {autorizadas}
    </span>
  );
}
