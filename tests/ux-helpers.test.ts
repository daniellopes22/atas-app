/**
 * Testes da lógica pura das melhorias de UX: urgência de vigência,
 * buscas salvas e itens em consulta visíveis nos filtros de adesão.
 */
import { describe, expect, it } from 'vitest';
import { urgenciaPorDias, urgenciaVigencia } from '../src/lib/vigenciaUrgencia';
import {
  parseSavedSearches,
  removeSavedSearch,
  serializeSavedSearches,
  suggestSearchName,
  upsertSavedSearch,
} from '../src/lib/buscasSalvas';
import { filterResults, initialResultFilters } from '../src/lib/filterResults';
import { itemSelectionKey } from '../src/lib/itemSelection';
import type { ARPItem, SearchFilters } from '../src/types';

describe('urgência da vigência', () => {
  it('classifica crítico até 30 dias, atenção até 60 e normal acima', () => {
    expect(urgenciaPorDias(0).nivel).toBe('critico');
    expect(urgenciaPorDias(30).nivel).toBe('critico');
    expect(urgenciaPorDias(31).nivel).toBe('atencao');
    expect(urgenciaPorDias(60).nivel).toBe('atencao');
    expect(urgenciaPorDias(61).nivel).toBe('normal');
  });

  it('rótulo textual acompanha a cor e vencida/desconhecida são explícitas', () => {
    expect(urgenciaPorDias(12).rotulo).toContain('crítico');
    expect(urgenciaPorDias(45).rotulo).toContain('atenção');
    expect(urgenciaPorDias(-1).rotulo).toBe('Vencida');
    expect(urgenciaPorDias(null).nivel).toBe('desconhecido');
    expect(urgenciaVigencia('2027-01-10', '2026-12-26').dias).toBe(15);
    expect(urgenciaVigencia('', '2026-12-26').nivel).toBe('desconhecido');
  });
});

const filtros: SearchFilters = {
  palavraChave: 'microcomputador 16gb ssd',
  esfera: ['F'],
  apenasVigentesHoje: true,
  fonte: 'api',
  pagina: 3,
  tamanhoPagina: 100,
};

describe('buscas salvas', () => {
  it('salva, serializa e relê sem perder filtros', () => {
    const saved = upsertSavedSearch([], '', filtros, '2026-12-26T12:00:00.000Z');
    expect(saved).toHaveLength(1);
    expect(saved[0].nome).toContain('microcomputador');
    expect(saved[0].filtros.pagina).toBe(1);
    const reread = parseSavedSearches(serializeSavedSearches(saved));
    expect(reread[0].filtros.palavraChave).toBe('microcomputador 16gb ssd');
    expect(reread[0].filtros.esfera).toEqual(['F']);
  });

  it('atualiza pelo nome em vez de duplicar e exclui pelo id', () => {
    const first = upsertSavedSearch([], 'Computadores', filtros, '2026-12-26T12:00:00.000Z');
    const second = upsertSavedSearch(first, 'computadores', { ...filtros, palavraChave: 'notebook' }, '2026-12-26T13:00:00.000Z');
    expect(second).toHaveLength(1);
    expect(second[0].filtros.palavraChave).toBe('notebook');
    expect(removeSavedSearch(second, second[0].id)).toHaveLength(0);
  });

  it('descarta conteúdo inválido sem quebrar', () => {
    expect(parseSavedSearches(null)).toEqual([]);
    expect(parseSavedSearches('não é json')).toEqual([]);
    expect(parseSavedSearches('[{"id":1},42]')).toEqual([]);
    expect(suggestSearchName({ esfera: ['F'], apenasVigentesHoje: true })).toBe('Busca sem descrição');
  });
});

function item(partial: Partial<ARPItem>): ARPItem {
  return {
    numeroAtaRegistroPreco: '1/2026',
    codigoUnidadeGerenciadora: '123456',
    numeroItem: '1',
    dataVigenciaFinal: '2027-06-01',
    valorUnitarioAta: 100,
    quantidadeAta: 10,
    ...partial,
  } as ARPItem;
}

describe('item em consulta nos filtros de adesão', () => {
  it('permanece visível enquanto consulta, sem virar permissão', () => {
    const pendingItem = item({});
    const confirmedNo = item({
      numeroItem: '2',
      saldoAdesao: { aceitaAdesao: false, saldoDisponivelOrgao: 0 } as ARPItem['saldoAdesao'],
    });
    const pending = new Set([itemSelectionKey(pendingItem)]);
    const result = filterResults([pendingItem, confirmedNo], initialResultFilters, '2026-12-26', pending);
    expect(result).toEqual([pendingItem]);
    // Sem o sinal de consulta em andamento, o não confirmado sai do filtro.
    expect(filterResults([pendingItem], initialResultFilters, '2026-12-26')).toEqual([]);
  });
});
