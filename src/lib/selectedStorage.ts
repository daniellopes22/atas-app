import { z } from 'zod';
import type { ARPItem } from '@/types';
import { itemParaPlanilhaSchema } from '@/lib/validation';
import { itemSelectionKey } from '@/lib/itemSelection';

export const SELECTION_STORAGE_KEY = 'pesquisa-atas-selecao-v1';

const storedItem = z.custom<ARPItem>(value => itemParaPlanilhaSchema.safeParse(value).success);
const storedSelection = z.object({ version: z.literal(1), items: z.array(storedItem).max(5000) });

export function readSelection(value: string): Record<string, ARPItem> {
  const parsed = storedSelection.parse(JSON.parse(value));
  return Object.fromEntries(parsed.items.map(item => [itemSelectionKey(item), item]));
}

export function serializeSelection(items: Record<string, ARPItem>): string {
  return JSON.stringify({ version: 1, items: Object.values(items) });
}
