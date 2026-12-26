/**
 * @module lib/itemSelection
 * Chaves e regras da seleção de itens (cesta) do usuário.
 */
import type { ARPItem } from '@/types';

export function itemSelectionKey(item: ARPItem): string {
  return JSON.stringify([
    item.numeroAtaRegistroPreco || item.numeroAta || item.numeroControlePncpAta,
    item.numeroItem,
    item.niFornecedor || item.nomeRazaoSocialFornecedor?.trim().toLocaleLowerCase('pt-BR') || '',
    item.uasg || item.codigoUnidadeGerenciadora,
  ]);
}
