import axios from 'axios';

export type Esfera = 'F' | 'E' | 'M';

async function consultarCadastro(path: string, params: Record<string, string>) {
  const response = await axios.get<{ resultado: unknown[] }>(`https://dadosabertos.compras.gov.br/modulo-uasg/${path}`, {
    params, timeout: 10_000, headers: { Accept: 'application/json' },
  });
  if (!Array.isArray(response.data?.resultado)) throw new Error('Resposta inválida do cadastro de órgãos.');
  return response.data.resultado;
}

export async function consultarEsfera(uasg: string): Promise<Esfera | undefined> {
  if (!/^\d{1,12}$/.test(uasg)) return undefined;
  for (const status of ['true', 'false']) {
    const unidades = await consultarCadastro('1_consultarUasg', { codigoUasg: uasg, statusUasg: status });
    const unidade = unidades.find((entry): entry is { codigoUasg: string; codigoOrgao: number } =>
      typeof entry === 'object' && entry !== null && 'codigoUasg' in entry && entry.codigoUasg === uasg &&
      'codigoOrgao' in entry && typeof entry.codigoOrgao === 'number' && entry.codigoOrgao > 0);
    if (!unidade) continue;
    for (const orgaoStatus of ['true', 'false']) {
      const orgaos = await consultarCadastro('2_consultarOrgao', { codigoOrgao: String(unidade.codigoOrgao), statusOrgao: orgaoStatus });
      const orgao = orgaos.find((entry): entry is { codigoOrgao: number; esfera: Esfera } =>
        typeof entry === 'object' && entry !== null && 'codigoOrgao' in entry && entry.codigoOrgao === unidade.codigoOrgao &&
        'esfera' in entry && (entry.esfera === 'F' || entry.esfera === 'E' || entry.esfera === 'M'));
      if (orgao) return orgao.esfera;
    }
    return undefined;
  }
  return undefined;
}
