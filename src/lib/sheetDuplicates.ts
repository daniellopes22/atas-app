import { ARPItem, SheetType } from '@/types';

function normalize(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/^'/, '')
    .replace(/\d+/g, digits => digits.replace(/^0+(?=\d)/, ''));
}

export function duplicateIndexes(items: ARPItem[], rows: unknown[][], type: SheetType): number[] {
  const [ataColumn, itemColumn] = type === 'consumo' ? [10, 11] :
    type === 'permanente' ? [9, 10] : [7, 8];
  const existing = new Set(rows.map(row => {
    const ata = normalize(row[ataColumn]);
    const item = normalize(row[itemColumn]);
    return ata && item ? JSON.stringify([ata, item]) : '';
  }).filter(Boolean));
  const duplicates: number[] = [];
  items.forEach((item, index) => {
    const ata = normalize(item.numeroAta);
    const number = normalize(item.numeroItemAta);
    if (!ata || !item.numeroItem || !number) throw new Error('Não é possível verificar duplicidade: falta o número da ata ou do item.');
    const key = JSON.stringify([ata, number]);
    if (existing.has(key)) duplicates.push(index);
    existing.add(key);
  });
  return duplicates;
}
