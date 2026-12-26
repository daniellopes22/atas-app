import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ARPItem } from '../src/types';
import { buscarNoIndice, criarIndice, expandirTermos } from '../src/lib/sqliteIndex';

function item(parcial: Partial<ARPItem>): ARPItem {
  return {
    descricaoItem: 'MICROCOMPUTADOR MEMORIA 16 GB SSD 512GB', nomePdm: 'Microcomputador',
    codigoCatmat: '123', codigoPdm: 6661, codigoUnidadeGerenciadora: '153178',
    niFornecedor: '12345678000190', tipoItem: 'Material', numeroCompra: '90001',
    dataVigenciaInicial: '2026-01-01', dataVigenciaFinal: '2027-01-01',
    aceitaAdesaoFonte: true,
    ...parcial,
  } as ARPItem;
}

describe('índice SQLite', () => {
  it('expande sinônimos sem esconder o termo original', () => {
    const { grupos, sinonimosAplicados } = expandirTermos('computador ssd');
    expect(grupos[0]).toContain('computador');
    expect(grupos[0]).toContain('microcomputador');
    expect(sinonimosAplicados).toContain('computador → microcomputador');
  });

  it('importa e busca com sinônimo, especificação compacta e filtros', () => {
    const caminho = join(mkdtempSync(join(tmpdir(), 'atas-sqlite-')), 'indice.sqlite');
    const total = criarIndice(caminho, [
      item({}),
      item({ descricaoItem: 'CADEIRA GIRATORIA', codigoCatmat: '999', dataVigenciaFinal: '2025-01-01' }),
    ], { assinatura: 'teste' });
    expect(total).toBe(2);
    const busca = buscarNoIndice(caminho, { esfera: ['F'], apenasVigentesHoje: true, palavraChave: 'computador 16gb ssd' }, '2026-12-26');
    expect(busca.total).toBe(1);
    expect(busca.sinonimosAplicados).toContain('computador → microcomputador');
    const filtrada = buscarNoIndice(caminho, { esfera: ['F'], apenasVigentesHoje: true, palavraChave: 'computador', codigoCatmat: '999' }, '2026-12-26');
    expect(filtrada.total).toBe(0);
  });
});
