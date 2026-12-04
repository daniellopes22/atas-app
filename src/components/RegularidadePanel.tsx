'use client';

import { useState } from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
import { copyCnpjToClipboard, getCertidoesPortais } from '@/lib/certidoes-links';
import type { ConsultaRegularidade, RegularidadeFornecedor } from '@/lib/complianceApi';
import { useToast } from './Toast';

const fontes: Array<{ key: keyof RegularidadeFornecedor; label: string }> = [
  { key: 'receita', label: 'Situação cadastral — Receita Federal' },
  { key: 'cadastro', label: 'Cadastro de fornecedores — Compras.gov.br' },
  { key: 'tcu', label: 'Licitantes inidôneos — TCU' },
  { key: 'ceis', label: 'CEIS — Portal da Transparência' },
  { key: 'cnep', label: 'CNEP — Portal da Transparência' },
];

function resultadoFonte(resultado: ConsultaRegularidade): string {
  if (resultado.situacao === 'indisponivel') return 'Consulta indisponível';
  if (resultado.situacao === 'nao_configurado') return 'Não configurada';
  if (resultado.situacao === 'sem_registros') return 'Nenhum registro encontrado';
  return 'Dados encontrados';
}

export default function RegularidadePanel({ cnpj, situacaoSicaf }: { cnpj: string; situacaoSicaf?: string }) {
  const { showToast } = useToast();
  const [resultado, setResultado] = useState<RegularidadeFornecedor | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [conferido, setConferido] = useState<Record<string, boolean>>({});
  const cnpjLimpo = cnpj.replace(/\D/g, '');
  const valido = cnpjLimpo.length === 14;

  const consultar = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/fornecedores/regularidade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cnpj: cnpjLimpo, revalidar: resultado !== null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível consultar a regularidade.');
      setResultado(data.regularidade);
    } catch (error) {
      setResultado(null);
      setError(error instanceof Error ? error.message : 'Não foi possível consultar a regularidade.');
    } finally {
      setLoading(false);
    }
  };

  return <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
    <h3 className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-4 w-4" /> Regularidade do fornecedor</h3>
    <p className="mt-2 text-sm">CNPJ: <span className="font-mono">{cnpj || 'Não informado'}</span></p>
    {situacaoSicaf && <p className="mt-1 text-sm">Situação SICAF informada no registro da ata: {situacaoSicaf}. Confirme a situação atual no SICAF.</p>}
    {!valido ? <p role="alert" className="mt-3 text-sm text-amber-800">CNPJ não informado ou inválido. Consulte o documento da ata.</p> : <>
      <button type="button" onClick={consultar} disabled={loading} className="mt-3 rounded-md bg-blue-800 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
        {loading ? 'Consultando fontes...' : resultado ? 'Consultar novamente' : 'Consultar dados do fornecedor'}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
      {resultado && <div className="mt-3 space-y-2" aria-live="polite">
        {fontes.map(({ key, label }) => <div key={key} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-1">
            <h4 className="font-medium">{label}</h4>
            <span className={resultado[key].situacao === 'indisponivel' || resultado[key].situacao === 'nao_configurado' || (resultado[key].situacao === 'encontrado' && (key === 'tcu' || key === 'ceis' || key === 'cnep')) ? 'text-amber-800' : 'text-slate-700'}>{resultadoFonte(resultado[key])}</span>
          </div>
          {resultado[key].detalhes.map((detail, index) => <p key={index} className="mt-1 text-slate-700">{detail}</p>)}
        </div>)}
      </div>}
      <h4 className="mt-4 text-sm font-semibold">Consultar documentos nos portais oficiais</h4>
      <div className="mt-2 flex flex-wrap gap-2">
        {getCertidoesPortais(cnpjLimpo).map(portal => <a key={portal.id} href={portal.url} target="_blank" rel="noopener noreferrer"
          onClick={() => {
            void copyCnpjToClipboard(cnpjLimpo).then(ok => showToast(ok ? 'success' : 'error', ok
              ? 'CNPJ copiado! Cole no portal aberto.'
              : 'Não foi possível copiar o CNPJ. Copie-o manualmente.'));
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-blue-800 hover:bg-blue-50">
          <ExternalLink className="h-4 w-4" />{portal.nome}
        </a>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        {getCertidoesPortais(cnpjLimpo).filter(portal => ['receita', 'fgts', 'cndt'].includes(portal.id)).map(portal => <label key={portal.id} className="flex items-center gap-2">
          <input type="checkbox" checked={Boolean(conferido[portal.id])} onChange={event => setConferido(previous => ({ ...previous, [portal.id]: event.target.checked }))} />
          {portal.nome} conferido
        </label>)}
      </div>
      <p className="mt-1 text-sm text-slate-600">As marcações são apenas anotações desta tela e não são salvas.</p>
    </>}
    <p className="mt-3 text-sm text-slate-600">Estas consultas são apenas apoio à triagem e não substituem certidões, a consulta atual ao SICAF ou a verificação de sanções e suas vigências.</p>
  </section>;
}
