/**
 * @module lib/referenceDate
 * Data de referência oficial e intervalos padrão de vigência.
 */
export function dateFromHttpHeader(header: string): string {
  const timestamp = Date.parse(header);
  if (!Number.isFinite(timestamp)) throw new Error('Data inválida informada pelo Portal de Compras.');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(timestamp));
  const part = (name: string) => parts.find(value => value.type === name)?.value;
  const result = `${part('year')}-${part('month')}-${part('day')}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) throw new Error('Data inválida informada pelo Portal de Compras.');
  return result;
}

function dateParts(date: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error('Data de referência inválida.');
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new Error('Data de referência inválida.');
  }
  return [year, month, day];
}

export function addCalendarMonths(date: string, months: number): string {
  const [year, month, day] = dateParts(date);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = dateParts(date);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return result.toISOString().slice(0, 10);
}

export function daysUntil(date: string, referenceDate: string): number | null {
  try {
    const [year, month, day] = dateParts(date.slice(0, 10));
    const [refYear, refMonth, refDay] = dateParts(referenceDate);
    return (Date.UTC(year, month - 1, day) - Date.UTC(refYear, refMonth - 1, refDay)) / 86_400_000;
  } catch {
    return null;
  }
}

export function getDefaultValidityRange(today: string): { min: string; max: string } {
  const min = addCalendarMonths(today, 1);
  return { min, max: addCalendarMonths(min, 12) };
}

export function getDefaultDateRange(today: string): { min: string; max: string } {
  return { min: addCalendarMonths(today, -12), max: today };
}
