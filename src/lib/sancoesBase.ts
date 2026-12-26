/**
 * @module lib/sancoesBase
 * CEIS/CNEP pela base oficial mensal do Portal da Transparência (CGU),
 * sem chave de API: download do zip, leitura em fluxo e busca pelo CNPJ.
 * A API com chave continua como alternativa quando configurada.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInflateRaw } from 'node:zlib';
import { Readable } from 'node:stream';
import { appCacheRoot } from './persistentCache';
import { parseCsvLine } from './csvBase';
import type { ConsultaRegularidade } from './complianceApi';

const MAX_IDADE_MS = 32 * 24 * 60 * 60 * 1000; // arquivo mensal

function mesesCandidatos(hoje: Date): string[] {
  const meses: string[] = [];
  for (let i = 0; i < 3; i++) {
    const data = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - i, 1));
    meses.push(`${data.getUTCFullYear()}${String(data.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return meses;
}

async function garantirArquivo(tipo: 'ceis' | 'cnep'): Promise<{ arquivo: string; mes: string } | null> {
  const dir = join(appCacheRoot(), 'sancoes-base');
  await mkdir(dir, { recursive: true });
  for (const mes of mesesCandidatos(new Date())) {
    const arquivo = join(dir, `${mes}_${tipo.toUpperCase()}.zip`);
    try {
      const info = await stat(arquivo);
      if (Date.now() - info.mtimeMs <= MAX_IDADE_MS) return { arquivo, mes };
    } catch { /* ainda não baixado */ }
    try {
      const response = await fetch(`https://portaldatransparencia.gov.br/download-de-dados/${tipo}/${mes}`, {
        headers: { 'User-Agent': 'atas-app/0.2 (consulta de sanções)' },
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) continue;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.readUInt32LE(0) !== 0x04034b50) continue;
      await writeFile(arquivo, buffer);
      return { arquivo, mes };
    } catch (error) {
      console.warn(`Base ${tipo.toUpperCase()} ${mes}: download falhou.`, error);
    }
  }
  return null;
}

async function* linhasDoZipLatin1(zipBuffer: Buffer): AsyncGenerator<string> {
  if (zipBuffer.readUInt32LE(0) !== 0x04034b50) throw new Error('Arquivo de sanções em formato inesperado.');
  const metodo = zipBuffer.readUInt16LE(8);
  const inicioDados = 30 + zipBuffer.readUInt16LE(26) + zipBuffer.readUInt16LE(28);
  const comprimido = zipBuffer.subarray(inicioDados);
  const fluxo = metodo === 8 ? Readable.from(comprimido).pipe(createInflateRaw()) : Readable.from(comprimido);
  fluxo.setEncoding('latin1');
  let resto = '';
  for await (const pedaco of fluxo) {
    resto += pedaco as string;
    let corte = resto.indexOf('\n');
    while (corte >= 0) {
      yield resto.slice(0, corte).replace(/\r$/, '');
      resto = resto.slice(corte + 1);
      corte = resto.indexOf('\n');
    }
  }
  if (resto) yield resto.replace(/\r$/, '');
}

function coluna(colunas: string[], ...trechos: string[]): number {
  return colunas.findIndex(nome => {
    const normalizado = nome.toLowerCase();
    return trechos.every(trecho => normalizado.includes(trecho));
  });
}

/**
 * Consulta CEIS/CNEP na base local mensal. Retorna `indisponivel` quando o
 * arquivo oficial não pôde ser baixado — nunca inventa ausência de sanção.
 */
export async function consultarSancoesBase(tipo: 'ceis' | 'cnep', cnpj: string): Promise<ConsultaRegularidade> {
  const base = await garantirArquivo(tipo);
  if (!base) {
    return { situacao: 'indisponivel', detalhes: [`Não foi possível baixar a base mensal do ${tipo.toUpperCase()}. Confira no Portal da Transparência.`] };
  }
  const formatado = cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  const zipBuffer = await readFile(base.arquivo);
  let colunas: string[] | null = null;
  const detalhes: string[] = [];
  for await (const linha of linhasDoZipLatin1(zipBuffer)) {
    if (!linha) continue;
    if (!colunas) {
      colunas = parseCsvLine(linha.replace(/^\uFEFF/, '').trim());
      continue;
    }
    if (!linha.includes(formatado) && !linha.includes(cnpj)) continue;
    const valores = parseCsvLine(linha);
    const idxDocumento = coluna(colunas, 'cnpj');
    const documento = idxDocumento >= 0 ? (valores[idxDocumento] || '').replace(/\D/g, '') : '';
    if (documento && documento !== cnpj) continue;
    const idxTipo = coluna(colunas, 'tipo', 'san');
    const idxOrgao = coluna(colunas, 'sancionador');
    const idxFim = coluna(colunas, 'final');
    const partes = [
      idxTipo >= 0 && valores[idxTipo] ? `Sanção: ${valores[idxTipo]}` : '',
      idxOrgao >= 0 && valores[idxOrgao] ? `órgão: ${valores[idxOrgao]}` : '',
      idxFim >= 0 && valores[idxFim] ? `fim: ${valores[idxFim]}` : '',
    ].filter(Boolean);
    detalhes.push(partes.length ? partes.join('; ') + '.' : 'Registro localizado; confira os detalhes no Portal da Transparência.');
    if (detalhes.length >= 5) break;
  }
  const referencia = `Base mensal ${base.mes.slice(4)}/${base.mes.slice(0, 4)} do Portal da Transparência.`;
  return detalhes.length
    ? { situacao: 'encontrado', detalhes: [...detalhes, referencia] }
    : { situacao: 'sem_registros', detalhes: [`Nenhum registro no ${tipo.toUpperCase()} para este CNPJ.`, referencia] };
}
