import { afterEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { consultarMarca, marcaQuerySchema } from '../src/lib/marcas';

const query = { idCompra: '98788505900292025', numeroItem: '00002', codigoCatmat: '624471', niFornecedor: '43182905000132' };
const match = { idCompraItem: '9878850590029202500002', numeroItemCompra: 2, codigoItemCatalogo: 624471, niFornecedor: '43182905000132', marca: 'Positivo' };

afterEach(() => vi.restoreAllMocks());

describe('marca da compra', () => {
  it('associa somente a compra, item, CATMAT e fornecedor exatos', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [
        { ...match, marca: 'Outra compra', idCompraItem: '9878850590029202600002' },
        { ...match, marca: 'Outro item', numeroItemCompra: 3 },
        { ...match, marca: 'Outro código', codigoItemCatalogo: 1 },
        { ...match, marca: 'Outro fornecedor', niFornecedor: '00000000000000' },
        match,
      ], totalRegistros: 5, totalPaginas: 1,
    } });
    expect(await consultarMarca(query)).toEqual({ marca: 'Positivo', situacao: 'encontrada' });
  });

  it('não escolhe entre marcas diferentes para a mesma identidade', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [match, { ...match, marca: 'Outra' }], totalRegistros: 2, totalPaginas: 1,
    } });
    expect(await consultarMarca(query)).toEqual({ marca: null, situacao: 'ambiguo' });
  });

  it('examina as páginas seguintes antes de confirmar a marca', async () => {
    const unrelated = { ...match, niFornecedor: '00000000000000' };
    const get = vi.spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: { resultado: Array(100).fill(unrelated), totalRegistros: 101, totalPaginas: 2 } })
      .mockResolvedValueOnce({ data: { resultado: [match], totalRegistros: 101, totalPaginas: 2 } });
    expect(await consultarMarca(query)).toEqual({ marca: 'Positivo', situacao: 'encontrada' });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('não confirma marca se a paginação estiver incompleta', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [match], totalRegistros: 2, totalPaginas: 1,
    } });
    await expect(consultarMarca(query)).rejects.toThrow('incompletos');
  });

  it('não inventa marca se faltar identificação ou correspondência', async () => {
    expect(marcaQuerySchema.safeParse({ ...query, niFornecedor: '' }).success).toBe(false);
    vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: {
      resultado: [{ ...match, marca: 'Outra', niFornecedor: '00000000000000' }], totalRegistros: 1, totalPaginas: 1,
    } });
    expect(await consultarMarca(query)).toEqual({ marca: null, situacao: 'nao_encontrada' });
  });
});
