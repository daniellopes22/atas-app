/**
 * @module lib/vigenciaUrgencia
 * Classificação de urgência da vigência da ata para sinalização visual e textual.
 * O rótulo textual acompanha a cor para não depender só dela (acessibilidade).
 */
import { daysUntil } from '@/lib/referenceDate';

export type NivelUrgencia = 'vencida' | 'critico' | 'atencao' | 'normal' | 'desconhecido';

export interface UrgenciaVigencia {
  nivel: NivelUrgencia;
  /** Dias restantes até o fim da vigência; null quando a data não é conhecida. */
  dias: number | null;
  /** Rótulo curto para a tela, ex.: "Vence em 12 dias (crítico)". */
  rotulo: string;
  /** Classes de cor (fundo/texto) do padrão visual do aplicativo. */
  classes: string;
}

/**
 * Classifica a urgência a partir dos dias restantes.
 * Até 30 dias = crítico, até 60 = atenção, acima = normal.
 */
export function urgenciaPorDias(dias: number | null): UrgenciaVigencia {
  if (dias === null || !Number.isFinite(dias)) {
    return { nivel: 'desconhecido', dias: null, rotulo: 'Validade não informada', classes: 'bg-slate-100 text-slate-700' };
  }
  if (dias < 0) {
    return { nivel: 'vencida', dias, rotulo: 'Vencida', classes: 'bg-rose-100 text-rose-800' };
  }
  if (dias <= 30) {
    return { nivel: 'critico', dias, rotulo: dias === 0 ? 'Vence hoje (crítico)' : `Vence em ${dias} dia${dias === 1 ? '' : 's'} (crítico)`, classes: 'bg-rose-100 text-rose-800' };
  }
  if (dias <= 60) {
    return { nivel: 'atencao', dias, rotulo: `Vence em ${dias} dias (atenção)`, classes: 'bg-amber-100 text-amber-900' };
  }
  return { nivel: 'normal', dias, rotulo: `${dias} dias de vigência`, classes: 'bg-emerald-100 text-emerald-900' };
}

/** Classifica a urgência da data final de vigência em relação à data de referência. */
export function urgenciaVigencia(dataVigenciaFinal: string | null | undefined, referenceDate: string): UrgenciaVigencia {
  return urgenciaPorDias(dataVigenciaFinal ? daysUntil(dataVigenciaFinal, referenceDate) : null);
}
