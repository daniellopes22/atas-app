import type { ARPItem } from '@/types';

export function itemSelectionKey(item: ARPItem): string {
  return JSON.stringify([
    item.numeroAtaRegistroPreco || item.numeroAta || item.numeroControlePncpAta,
    item.numeroItem,
    item.niFornecedor,
    item.uasg || item.codigoUnidadeGerenciadora,
  ]);
}
