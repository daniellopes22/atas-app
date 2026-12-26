/**
 * @module lib/selectedStorage
 * Persistência local da seleção de itens no navegador.
 */
import { z } from 'zod';
import type { ARPItem } from '@/types';
import { itemParaPlanilhaSchema } from '@/lib/validation';
import { itemSelectionKey } from '@/lib/itemSelection';

export const SELECTION_STORAGE_KEY = 'pesquisa-atas-selecao-v1';

const storedSelection = z.object({ version: z.literal(1), items: z.array(z.unknown()).max(5000) });

export function readSelection(value: string): Record<string, ARPItem> {
  const parsed = storedSelection.parse(JSON.parse(value));
  const valid = parsed.items.filter(
    (item): item is ARPItem => itemParaPlanilhaSchema.safeParse(item).success,
  );
  return Object.fromEntries(valid.map(item => [itemSelectionKey(item), item]));
}

export function serializeSelection(items: Record<string, ARPItem>): string {
  return JSON.stringify({ version: 1, items: Object.values(items) });
}
