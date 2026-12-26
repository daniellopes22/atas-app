import { ARPItem, SheetType } from '@/types';

function normalize(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/^'/, '')
    .replace(/\d+/g, digits => digits.replace(/^0+(?=\d)/, ''));
}

function normalizeUasg(value: unknown): string {
  const match = /^\s*'?(\d{1,12})\b/.exec(String(value ?? ''));
  return match ? match[1].replace(/^0+(?=\d)/, '') : '';
}

export function duplicateIndexes(items: ARPItem[], rows: unknown[][], type: SheetType): number[] {
  const [ataColumn, itemColumn, uasgColumn] = type === 'consumo' ? [10, 11, 8] :
    type === 'permanente' ? [9, 10, 7] : [7, 8, 5];
  const existing = new Set<string>();
  for (const row of rows) {
    const ata = normalize(row[ataColumn]);
    const item = normalize(row[itemColumn]);
    if (!ata || !item) continue;
    const uasg = normalizeUasg(row[uasgColumn]);
    // Atas de órgãos diferentes podem ter o mesmo número: a UASG faz parte da
    // chave. Sem UASG na linha, mantém a chave antiga ata+item como reserva.
    existing.add(JSON.stringify(uasg ? [ata, item, uasg] : [ata, item]));
  }
  const duplicates: number[] = [];
  items.forEach((item, index) => {
    const ata = normalize(item.numeroAta);
    const number = normalize(item.numeroItemAta);
    if (!ata || !item.numeroItem || !number) throw new Error('Não é possível verificar duplicidade: falta o número da ata ou do item.');
    const uasg = normalizeUasg(item.uasg || item.codigoUnidadeGerenciadora);
    const key = JSON.stringify(uasg ? [ata, number, uasg] : [ata, number]);
    if (existing.has(key) || existing.has(JSON.stringify([ata, number]))) duplicates.push(index);
    existing.add(key);
  });
  return duplicates;
}
