/**
 * @fileoverview Drawer lateral acessível (`role="dialog"`) com especificações, fornecedor,
 * cálculo visual de saldo Lei 14.133/2021, links PNCP/Comprasnet e painel de regularidade do fornecedor.
 *
 * @module components/ItemDetailsDrawer
 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ARPItem, FornecedorContato } from '@/types';
import { safeHttpsUrl, convertToPncpAtaLink, convertToPncpEditalLink, convertToPropostaItemLink, formatContatoPlanilha } from '@/lib/links';
import { Copy, ExternalLink, X } from 'lucide-react';
import RegularidadePanel from './RegularidadePanel';
import { saldoAdesaoSchema } from '@/lib/validation';
import { itemSelectionKey } from '@/lib/itemSelection';
import { useFocusTrap } from './useFocusTrap';

/** Propriedades de {@link ItemDetailsDrawer} */
interface ItemDetailsDrawerProps {
  /** Item ARP selecionado para inspeção; `null` mantém o drawer fechado */
  item: ARPItem | null;
  /** Callback para fechar o drawer (clique no backdrop, botão X ou tecla Escape) */
  onClose: () => void;
  onUpdate: (item: Partial<ARPItem>) => void;
  brandStatus?: 'loading' | 'done' | 'none' | 'ambiguous' | 'error';
  brandError?: string;
  onRetryBrand: () => void;
  uasgProprioOrgao: string;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <button
      onClick={() => navigator.clipboard.writeText(value)}
      className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none"
      disabled={!value}
    >
      <Copy className="h-3.5 w-3.5" /> {label}
    </button>
  );
}

/**
 * Painel lateral de detalhes do item ARP com atalhos de cópia e links externos oficiais.
 *
 * @param {ItemDetailsDrawerProps} props
 * @returns {JSX.Element | null}
 */
export default function ItemDetailsDrawer({ item, onClose, onUpdate, brandStatus, brandError, onRetryBrand, uasgProprioOrgao }: ItemDetailsDrawerProps) {
  if (!item) return null;
  return <ItemDetailsContent key={JSON.stringify([itemSelectionKey(item), uasgProprioOrgao])} item={item} onClose={onClose} onUpdate={onUpdate} brandStatus={brandStatus} brandError={brandError} onRetryBrand={onRetryBrand} uasgProprioOrgao={uasgProprioOrgao} />;
}

function ItemDetailsContent({ item, onClose, onUpdate, brandStatus, brandError, onRetryBrand, uasgProprioOrgao }: Omit<ItemDetailsDrawerProps, 'item'> & { item: ARPItem }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams.get('detailTab');
  const activeTab = tabFromUrl === 'fornecedor' || tabFromUrl === 'adesoes' ? tabFromUrl : 'itens';
  const saldo = item.saldoAdesao;
  const saldoConfirmado = !!saldo && (saldo.statusValidacao === 'validado_oficial' || saldo.statusValidacao === 'validado_sem_adesoes') && saldo.quantidadeAceitaCompleta !== false;
  const [contatoConsultado, setContatoConsultado] = useState<FornecedorContato | undefined>(item.contatoFornecedor);
  const [loadingContato, setLoadingContato] = useState(false);
  const [loadingSaldo, setLoadingSaldo] = useState(false);
  const saldoController = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);
  const [contactError, setContactError] = useState('');
  const [saldoError, setSaldoError] = useState('');
  const [empenhos, setEmpenhos] = useState<Array<{ unidade?: string | null; tipo?: string | null; quantidadeEmpenhada?: number | null; saldoEmpenho?: number | null }> | null>(null);
  const [loadingEmpenhos, setLoadingEmpenhos] = useState(false);
  const [empenhosError, setEmpenhosError] = useState('');
  const [quantidadeManual, setQuantidadeManual] = useState(item.limiteManualAdesao?.toString() ?? '');
  const [justificativaManual, setJustificativaManual] = useState(item.justificativaLimiteManual ?? '');
  const [usarQuantidadeManual, setUsarQuantidadeManual] = useState(item.limiteManualAdesao !== undefined || !!item.justificativaLimiteManual);
  const [quantidadeDesejada, setQuantidadeDesejada] = useState(item.quantidadeDesejadaAdesao?.toString() || '');
  const [precoPraticado, setPrecoPraticado] = useState<{ quantidadeAmostras: number; mediana: number | null; media: number | null; menor: number | null; maior: number | null; parcial: boolean } | null>(null);
  const [precoError, setPrecoError] = useState('');
  const [objetoAta, setObjetoAta] = useState<{ objeto: string; quantidadeItens: number | null; valorTotal: number | null } | null>(null);
  const [unidades, setUnidades] = useState<Array<{ codigoUnidade: string; nomeUnidade: string; tipoUnidade: string; quantidadeRegistrada: number | null }> | null>(null);
  const [unidadesError, setUnidadesError] = useState('');
  const ata = safeHttpsUrl(item.linkAtaPncp || '') || convertToPncpAtaLink(item.numeroControlePncpAta);
  const edital = safeHttpsUrl(item.linkEditalPncp || '') || convertToPncpEditalLink(item.numeroControlePncpAta);
  const proposta = convertToPropostaItemLink(item);
  const contato = contatoConsultado || { cnpj: item.niFornecedor, razaoSocial: item.nomeRazaoSocialFornecedor };

  useEffect(() => () => { saldoController.current?.abort(); }, [uasgProprioOrgao]);

  useEffect(() => {
    const controller = new AbortController();
    if (item.codigoCatmat) {
      fetch('/api/atas/preco', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ codigoItemCatalogo: item.codigoCatmat, tipo: item.tipoItem === 'Serviço' ? 'servico' : 'material' }),
      }).then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setPrecoPraticado(result.preco);
      }).catch(error => {
        if (!controller.signal.aborted) setPrecoError(error instanceof Error ? error.message : 'Não foi possível consultar preços praticados.');
      });
    }
    if (item.numeroControlePncpAta) {
      fetch('/api/atas/objeto', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ numeroControlePncpAta: item.numeroControlePncpAta }),
      }).then(async response => {
        const result = await response.json();
        if (response.ok) setObjetoAta(result.ata);
      }).catch(() => {});
    }
    if (item.numeroAtaRegistroPreco && item.codigoUnidadeGerenciadora && item.numeroItem) {
      fetch('/api/atas/unidades', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ numeroAta: item.numeroAtaRegistroPreco, unidadeGerenciadora: item.codigoUnidadeGerenciadora, numeroItem: item.numeroItem }),
      }).then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setUnidades(result.unidades);
      }).catch(error => {
        if (!controller.signal.aborted) setUnidadesError(error instanceof Error ? error.message : 'Não foi possível consultar as unidades.');
      });
    }
    return () => controller.abort();
  }, [item.codigoCatmat, item.tipoItem, item.numeroControlePncpAta, item.numeroAtaRegistroPreco, item.codigoUnidadeGerenciadora, item.numeroItem]);

  const selectTab = (tab: 'itens' | 'fornecedor' | 'adesoes') => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === 'itens') params.delete('detailTab');
    else params.set('detailTab', tab);
    router.replace(`${pathname}?${params.toString()}${window.location.hash}`, { scroll: false });
  };

  const consultarContato = async () => {
    setLoadingContato(true);
    setContactError('');
    try {
      const response = await fetch('/api/fornecedores/contato', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cnpj: (item.niFornecedor || '').replace(/\D/g, '') }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setContatoConsultado(result.contato);
      onUpdate?.({ contatoFornecedor: result.contato });
    } catch (error) {
      setContactError(error instanceof Error ? error.message : 'Não foi possível consultar o contato.');
    } finally { setLoadingContato(false); }
  };

  const consultarSaldo = async (revalidar = false) => {
    const controller = new AbortController();
    saldoController.current?.abort();
    saldoController.current = controller;
    setLoadingSaldo(true);
    setSaldoError('');
    try {
      const response = await fetch('/api/atas/adesoes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          numeroAta: item.numeroAtaRegistroPreco,
          unidadeGerenciadora: item.codigoUnidadeGerenciadora,
          numeroItem: item.numeroItem,
          quantidadeAta: item.quantidadeAta,
          maximoAdesao: item.maximoAdesao || undefined,
          uasgProprioOrgao: uasgProprioOrgao.trim() || undefined,
          revalidar,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      const saldo = saldoAdesaoSchema.parse(result.saldo);
      if (controller.signal.aborted) return;
      onUpdate?.({ saldoAdesao: saldo });
    } catch (error) {
      if (controller.signal.aborted) return;
      onUpdate?.({ saldoAdesao: undefined });
      setSaldoError(error instanceof Error ? error.message : 'Não foi possível consultar as adesões.');
    } finally {
      if (saldoController.current === controller) {
        saldoController.current = null;
        setLoadingSaldo(false);
      }
    }
  };

  const limiteLegal = saldo?.saldoDisponivelOrgao ?? saldo?.disponivelParaOrgao ?? 0;
  const limiteManualValido = usarQuantidadeManual && quantidadeManual !== '' && Number.isFinite(Number(quantidadeManual)) && Number(quantidadeManual) >= 0 && justificativaManual.trim().length > 0;
  const limiteAplicado = limiteManualValido
    ? Number(quantidadeManual)
    : limiteLegal;
  const desejada = quantidadeDesejada === '' ? undefined : Number(quantidadeDesejada);
  const quantidadeExcedeLimite = desejada !== undefined && (!Number.isFinite(desejada) || desejada < 0 || desejada > limiteAplicado);
  const percentualUsado = saldo?.quantidadeHomologada
    ? Math.min(100, Math.max(0, (saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada) / (saldo.tetoGlobal ?? saldo.quantidadeHomologada * 2) * 100))
    : 0;

  const consultarEmpenhos = async () => {
    setLoadingEmpenhos(true);
    setEmpenhosError('');
    try {
      const response = await fetch('/api/atas/empenhos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ numeroAta: item.numeroAtaRegistroPreco, unidadeGerenciadora: item.codigoUnidadeGerenciadora, numeroItem: item.numeroItem }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setEmpenhos(result.registros);
    } catch (error) {
      setEmpenhos(null);
      setEmpenhosError(error instanceof Error ? error.message : 'Não foi possível consultar empenhos.');
    } finally { setLoadingEmpenhos(false); }
  };

  return <div ref={dialogRef} className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Detalhes do item" onKeyDown={(event) => event.key === 'Escape' && onClose()}>
    <button aria-label="Fechar detalhes" tabIndex={-1} className="absolute inset-0 bg-slate-950/40" onClick={onClose} />
    <aside className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-6 py-4">
        <div><p className="text-sm text-gray-500">Detalhes da ata</p><h2 className="font-semibold text-gray-900">Item {item.numeroItem ? item.numeroItemAta : 'não informado'} · Ata {item.numeroAta || 'não informada'}</h2></div>
        <button onClick={onClose} aria-label="Fechar" autoFocus className="rounded-lg p-2 hover:bg-gray-100"><X /></button>
      </div>
      <nav role="tablist" aria-label="Seções dos detalhes da ata" className="sticky top-[73px] z-10 flex overflow-x-auto border-b bg-white px-4">
        {([
          ['itens', 'Itens da Ata'],
          ['fornecedor', 'Fornecedor'],
          ['adesoes', 'Adesões / Empenhos'],
        ] as const).map(([tab, label]) => (
          <button key={tab} type="button" role="tab" id={`tab-${tab}`} aria-controls={`painel-${tab}`} aria-selected={activeTab === tab} onClick={() => selectTab(tab)}
            className={`min-h-12 shrink-0 border-b-2 px-3 text-sm font-medium ${activeTab === tab ? 'border-blue-800 text-blue-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
            {label}
          </button>
        ))}
      </nav>
      <div className="space-y-6 p-6">
        {activeTab === 'itens' && <>
        <section><div className="mb-2 flex items-center justify-between"><h3 className="font-semibold">Especificações completas</h3><CopyButton value={item.descricaoItem} label="Copiar descrição" /></div><p className="whitespace-pre-wrap rounded-lg bg-gray-50 p-4 text-sm leading-6 text-gray-700">{item.descricaoItem}</p></section>
        <section className="rounded-xl border p-4">
          <h3 className="font-semibold">Marca informada na compra</h3>
          <p className="mt-2 text-sm">{item.marcaModelo || (brandStatus === 'loading' ? 'Consultando...' : 'Não confirmada')}</p>
          <p className="mt-1 text-xs text-gray-600">Fonte: pesquisa de preços do Compras.gov.br. A marca corresponde à compra, ao item e ao fornecedor; confirme também na ata.</p>
          {brandStatus === 'ambiguous' && <p role="alert" className="mt-2 text-sm text-amber-800">A fonte informou marcas diferentes para este item. Confira os documentos da compra.</p>}
          {brandStatus === 'none' && <p className="mt-2 text-sm text-gray-600">Nenhuma marca correspondente foi encontrada.</p>}
          {brandError && <p role="alert" className="mt-2 text-sm text-red-700">{brandError}</p>}
          <button type="button" onClick={onRetryBrand} disabled={brandStatus === 'loading'} className="mt-3 rounded-md border px-3 py-1 text-sm disabled:opacity-50">Consultar novamente</button>
        </section>
        {objetoAta?.objeto && <section className="rounded-xl border p-4"><h3 className="font-semibold">Objeto da ata</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">{objetoAta.objeto}</p>{objetoAta.quantidadeItens !== null && <p className="mt-1 text-xs text-gray-600">Itens na ata: {objetoAta.quantidadeItens}</p>}</section>}
        <section className="rounded-xl border p-4">
          <h3 className="font-semibold">Preço da ata × preço praticado</h3>
          {precoError && <p role="alert" className="mt-2 text-sm text-red-700">{precoError}</p>}
          {!precoPraticado && !precoError && <p className="mt-2 text-sm text-gray-600">Consultando preços praticados do mesmo código de catálogo...</p>}
          {precoPraticado && (precoPraticado.mediana === null
            ? <p className="mt-2 text-sm text-gray-600">Sem preços praticados localizados para este código; comparação não confirmada.</p>
            : <div className="mt-2 text-sm text-gray-700">
                <p>Valor registrado na ata: <strong>{item.valorUnitarioAta.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong></p>
                <p>Mediana praticada: <strong>{precoPraticado.mediana.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong> ({precoPraticado.quantidadeAmostras} compras{precoPraticado.parcial ? ', amostra parcial' : ''}; menor {precoPraticado.menor?.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}, maior {precoPraticado.maior?.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})</p>
                <p className={item.valorUnitarioAta <= precoPraticado.mediana ? 'font-medium text-emerald-800' : 'font-medium text-amber-800'}>
                  {item.valorUnitarioAta <= precoPraticado.mediana
                    ? `${((1 - item.valorUnitarioAta / precoPraticado.mediana) * 100).toFixed(1)}% abaixo da mediana praticada`
                    : `${((item.valorUnitarioAta / precoPraticado.mediana - 1) * 100).toFixed(1)}% acima da mediana praticada`}
                </p>
                <p className="mt-1 text-xs text-gray-600">Comparação pelo código de catálogo, que pode agrupar especificações diferentes; confira a descrição das compras antes de usar como referência.</p>
              </div>)}
        </section>
        <section className="flex flex-wrap gap-2">{[[ata, 'Ata no PNCP'], [edital, 'Edital/documentos no PNCP'], [proposta, 'Proposta no Comprasnet']].filter(([url]) => url).map(([url, label]) => <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"><ExternalLink className="h-4 w-4" />{label}</a>)}</section>
        </>}
        {activeTab === 'fornecedor' && <>
        <section className="rounded-xl border p-4"><h3 className="font-semibold">Fornecedor</h3><p className="mt-2 font-medium">{contato.razaoSocial || 'Não informado'}</p><p className="text-sm text-gray-600">CNPJ: {contato.cnpj || 'Não informado'}</p><p className="text-sm text-gray-600">E-mail: {contato.email || 'Não informado'}</p><p className="text-sm text-gray-600">Telefone: {contato.telefone || 'Não informado'}</p>{contatoConsultado?.porteEmpresaNome && <p className="text-sm text-gray-600">Porte: {contatoConsultado.porteEmpresaNome}</p>}{contatoConsultado?.naturezaJuridica && <p className="text-sm text-gray-600">Natureza jurídica: {contatoConsultado.naturezaJuridica}</p>}<div className="mt-3 flex flex-wrap gap-2"><button onClick={consultarContato} disabled={loadingContato} className="rounded-md border px-2 py-1 text-xs font-medium disabled:opacity-50">{loadingContato ? 'Consultando...' : 'Buscar contato'}</button><CopyButton value={contato.cnpj || ''} label="Copiar CNPJ" /><CopyButton value={formatContatoPlanilha(contato)} label="Copiar contato" /></div>{contactError && <p role="alert" className="mt-2 text-sm text-red-700">{contactError}</p>}</section>
        {item.niFornecedor && <section className="rounded-xl border p-4"><h3 className="font-semibold">Outras atas deste fornecedor</h3><p className="mt-1 text-sm text-gray-600">Pesquisa itens de atas vigentes do mesmo fornecedor, em todas as esferas.</p><a href={`/buscar?niFornecedor=${item.niFornecedor.replace(/\D/g, '')}&esfera=F,E,M`} className="mt-2 inline-block rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-900 hover:bg-blue-100">Buscar outras atas do fornecedor</a></section>}
        <RegularidadePanel cnpj={contato.cnpj || ''} situacaoSicaf={item.situacaoSicaf} />
        </>}
        {activeTab === 'adesoes' && <>
        <section className="rounded-xl border border-blue-100 bg-blue-50 p-4">
          <h3 className="font-semibold text-blue-950">Saldo para adesão (carona)</h3>
          <p className="mt-1 text-sm text-blue-900">A estimativa considera a regra geral de 50% por órgão e 200% no total. Confirme a quantidade registrada, as condições da ata e eventuais exceções legais com o órgão gerenciador.</p>
          <p className="mt-3 text-sm text-blue-950">UASG do seu órgão: {uasgProprioOrgao || 'não informada'}. Para alterar, use o campo no início da página e revalide o saldo.</p>
          <button onClick={() => consultarSaldo(Boolean(saldo))} disabled={loadingSaldo} className="mt-3 rounded-md border bg-white px-3 py-1 text-sm disabled:opacity-50">{loadingSaldo ? 'Consultando adesões...' : saldo ? 'Revalidar Saldo' : 'Consultar adesões'}</button>
          {saldoError && <p role="alert" className="mt-2 text-sm text-red-700">{saldoError}</p>}
          {saldo && <>
            <dl className="mt-3 grid grid-cols-1 gap-2 text-sm text-blue-950 sm:grid-cols-3">
              <div className="rounded-lg bg-white p-3"><dt className="text-xs text-blue-700">O órgão permite adesão?</dt><dd className="font-semibold">{saldo.aceitaAdesao === true ? 'Sim, permite' : saldo.aceitaAdesao === false ? 'Não permite' : 'Não confirmado pelo Portal'}</dd></div>
              <div className="rounded-lg bg-white p-3"><dt className="text-xs text-blue-700">Quantitativo remanescente</dt><dd className="font-semibold">{saldoConfirmado ? saldo.saldoDisponivelOrgao : 'Não confirmado'}</dd></div>
              <div className="rounded-lg bg-white p-3"><dt className="text-xs text-blue-700">Há adesões autorizadas?</dt><dd className="font-semibold">{!saldoConfirmado ? 'Não confirmado' : (saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada) > 0 ? `Sim — ${saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada} em quantidade aceita` : 'Não — nenhuma autorizada'}</dd></div>
            </dl>
            <div className={`mt-3 rounded-lg border p-3 text-sm ${saldo.statusValidacao === 'fallback_teto_legal' || saldo.quantidadeAceitaCompleta === false ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-green-200 bg-green-50 text-green-950'}`}>
              {saldo.statusValidacao === 'fallback_teto_legal'
                ? 'O Portal não confirmou as adesões. Abaixo está somente o teto legal teórico; revalide antes de usar.'
                : saldo.quantidadeAceitaCompleta === false
                  ? 'O Portal retornou dados incompletos sobre as quantidades aceitas. O saldo não está confirmado.'
                : saldo.statusValidacao === 'validado_sem_adesoes'
                  ? 'O Portal não retornou adesões para este item. Confirme a ata e a disponibilidade com o órgão gerenciador.'
                  : 'Consulta de adesões concluída com dados do Portal. Confirme a disponibilidade com o órgão gerenciador.'}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm text-blue-950">
              <div><dt className="text-xs text-blue-700">Quantidade registrada</dt><dd className="font-semibold">{saldo.quantidadeHomologada}</dd></div>
              <div><dt className="text-xs text-blue-700">Teto global (200%)</dt><dd className="font-semibold">{saldo.tetoGlobal ?? saldo.quantidadeHomologada * 2}</dd></div>
              <div><dt className="text-xs text-blue-700">Limite por órgão (50%)</dt><dd className="font-semibold">{saldo.tetoIndividualOrgao ?? saldo.limiteOrgaoCarona}</dd></div>
              <div><dt className="text-xs text-blue-700">Caronas aceitas</dt><dd className="font-semibold">{!saldoConfirmado ? 'Não confirmado pelo Portal' : saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada}</dd></div>
              <div><dt className="text-xs text-blue-700">Caronas solicitadas</dt><dd className="font-semibold">{saldo.quantidadeSolicitadaCompleta ? saldo.totalQuantidadeSolicitadaGeral : 'Não informado pelo Portal'}</dd></div>
              <div><dt className="text-xs text-blue-700">Solicitações pendentes</dt><dd className={`font-semibold ${(saldo.totalQuantidadeSolicitadaPendente ?? 0) > 0 ? 'text-amber-800' : ''}`}>{saldo.situacaoCompleta ? saldo.totalQuantidadeSolicitadaPendente : 'Situação não informada pelo Portal'}</dd></div>
              <div><dt className="text-xs text-blue-700">{saldoConfirmado ? 'Limite legal calculado para o órgão' : 'Limite teórico não confirmado'}</dt><dd className="font-semibold">{saldo.disponivelParaOrgao ?? saldo.saldoDisponivelOrgao}</dd></div>
              <div><dt className="text-xs text-blue-700">Disponível após saldo atual do Portal</dt><dd className="font-semibold">{saldoConfirmado ? saldo.saldoDisponivelOrgao : 'Não confirmado'}</dd></div>
            </dl>
            <p className="mt-2 text-sm text-blue-950">Pressão sobre o saldo: <strong>{saldoConfirmado ? `${saldo.totalQuantidadeAceita ?? saldo.quantidadeAutorizada} autorizado(s)` : 'autorizadas não confirmadas'}</strong>{saldo.situacaoCompleta ? `, ${saldo.totalQuantidadeSolicitadaPendente ?? 0} pendente(s) de análise` : ', pendências não informadas'}{item.quantidadeEmpenhada ? `, ${item.quantidadeEmpenhada} já empenhado(s) no item` : ''}.</p>
            {saldo.saldoGlobalInformadoPortal !== undefined && <p className="mt-2 text-xs text-blue-800">Saldo global informado pelo Portal para a unidade gerenciadora: {saldo.saldoGlobalInformadoPortal}.</p>}
            {!saldo.situacaoCompleta && saldo.statusValidacao !== 'fallback_teto_legal' && <p className="mt-2 text-xs text-amber-800">O Portal não informa a situação de todas as solicitações; pendências não podem ser confirmadas por esta consulta.</p>}
            {saldoConfirmado && <div className="mt-3 h-2 overflow-hidden rounded-full bg-blue-100"><div className="h-full bg-blue-600" style={{ width: `${percentualUsado}%` }} /></div>}
            <p className="mt-1 text-xs text-blue-800">{!saldoConfirmado ? 'Consumo do teto global não confirmado.' : `Teto global comprometido nas adesões informadas: ${percentualUsado.toFixed(1)}%.`}</p>
            {saldo.adesoes && saldo.adesoes.length > 0 && <details className="mt-3 text-sm text-blue-950"><summary className="cursor-pointer">Ver órgãos e adesões ({saldo.adesoes.length})</summary><div className="mt-2 max-h-64 space-y-2 overflow-auto">{saldo.adesoes.map((adesao, index) => <div key={index} className="rounded border border-blue-100 bg-white p-2"><p className="font-medium">{adesao.unidadeNaoParticipante || 'Órgão não informado'}{adesao.uasgNaoParticipante ? ` · UASG ${adesao.uasgNaoParticipante}` : ''}</p><p className="text-xs">Situação: {adesao.situacao || 'não informada'} · Solicitada: {adesao.quantidadeSolicitadaInformada ? adesao.quantidadeSolicitada : 'não informada'} · Aceita: {adesao.quantidadeAceitaInformada ? adesao.quantidadeAceita : 'não informada'}</p><p className="text-xs">Análise: {adesao.dataAprovacaoAnalise?.slice(0, 10).split('-').reverse().join('/') || 'data não informada'}</p></div>)}</div></details>}
          </>}
          <div className="mt-4 rounded-lg bg-white p-3 text-sm text-blue-950">
            <h4 className="font-semibold">Unidades gerenciadora e participantes</h4>
            {unidadesError && <p role="alert" className="mt-1 text-red-700">{unidadesError}</p>}
            {!unidades && !unidadesError && <p className="mt-1 text-blue-900">Consultando unidades do item...</p>}
            {unidades && (unidades.length === 0
              ? <p className="mt-1 text-blue-900">A fonte não retornou unidades para este item.</p>
              : <ul className="mt-1 max-h-48 space-y-1 overflow-auto">{unidades.map((unidade, index) => <li key={index}>{unidade.tipoUnidade || 'Unidade'} — {unidade.nomeUnidade || 'nome não informado'}{unidade.codigoUnidade ? ` (UASG ${unidade.codigoUnidade})` : ''}{unidade.quantidadeRegistrada !== null ? `: ${unidade.quantidadeRegistrada} registrado(s)` : ''}</li>)}</ul>)}
          </div>
          <label className="mt-4 block text-sm font-medium text-blue-950">Quantidade que seu órgão deseja solicitar
            <input type="number" min="0" step="1" value={quantidadeDesejada} onChange={event => {
              const value = event.target.value;
              setQuantidadeDesejada(value);
              const parsed = Number(value);
              onUpdate({ quantidadeDesejadaAdesao: value !== '' && Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined });
            }} className="mt-1 block w-full rounded-md border border-blue-200 bg-white px-3 py-2" />
          </label>
          {desejada !== undefined && !saldo && !limiteManualValido && <p role="alert" className="mt-1 text-sm text-amber-800">Consulte o saldo antes de avaliar a quantidade desejada.</p>}
          {quantidadeExcedeLimite && (saldo || limiteManualValido) && <p role="alert" className="mt-1 text-sm text-red-700">A quantidade excede o limite aplicado ({limiteAplicado}). O limite considerado é {limiteManualValido ? 'o limite manual informado' : !saldoConfirmado ? 'o limite teórico, ainda não confirmado' : saldo?.limiteQueRestringe === 'portal' ? 'o saldo atual informado pelo Portal' : saldo?.limiteQueRestringe === 'global' ? 'o saldo global de 200%' : 'o limite de 50% por órgão'}.</p>}
          <label className="mt-3 flex items-start gap-2 text-xs text-blue-950"><input type="checkbox" checked={usarQuantidadeManual} onChange={event => {
            setUsarQuantidadeManual(event.target.checked);
            if (!event.target.checked) {
              setQuantidadeManual('');
              setJustificativaManual('');
              onUpdate({ limiteManualAdesao: undefined, justificativaLimiteManual: undefined, uasgReferenciaLimiteManual: undefined });
            }
          }} className="mt-0.5" />Tenho extrato atualizado e quero informar manualmente um limite diferente.</label>
          {usarQuantidadeManual && <>
            <label className="mt-2 block text-sm text-blue-950">Limite confirmado no extrato
              <input type="number" min="0" step="1" value={quantidadeManual} onChange={event => {
                const value = event.target.value;
                setQuantidadeManual(value);
                const parsed = Number(value);
                onUpdate({ limiteManualAdesao: value !== '' && Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined, uasgReferenciaLimiteManual: uasgProprioOrgao });
              }} className="mt-1 block w-full rounded-md border border-blue-200 bg-white px-3 py-2" />
            </label>
            <label className="mt-2 block text-sm text-blue-950">Justificativa e referência do extrato
              <textarea maxLength={1000} value={justificativaManual} onChange={event => {
                setJustificativaManual(event.target.value);
                onUpdate({ justificativaLimiteManual: event.target.value, uasgReferenciaLimiteManual: uasgProprioOrgao });
              }} className="mt-1 block w-full rounded-md border border-blue-200 bg-white px-3 py-2" />
            </label>
            {!limiteManualValido && <p role="alert" className="mt-2 text-sm text-amber-800">Informe o limite e a justificativa para usá-lo na comparação.</p>}
            <p className="mt-2 text-sm text-blue-950">O ajuste é apenas uma anotação para comparação; não altera o saldo consultado nem as fórmulas exportadas. Confira os limites legais e registre o extrato no processo.</p>
          </>}
        </section>
        <section className="rounded-xl border p-4">
          <h3 className="font-semibold">Empenhos do item</h3>
          <p className="mt-1 text-xs text-gray-600">Os registros são apresentados por unidade e tipo; não são somados automaticamente.</p>
          <button type="button" onClick={consultarEmpenhos} disabled={loadingEmpenhos} className="mt-3 rounded-md border px-3 py-1 text-sm disabled:opacity-50">{loadingEmpenhos ? 'Consultando...' : 'Consultar empenhos'}</button>
          {empenhosError && <p role="alert" className="mt-2 text-sm text-red-700">{empenhosError}</p>}
          {empenhos && (empenhos.length === 0 ? <p className="mt-2 text-sm">Nenhum empenho encontrado para este item.</p> : <ul className="mt-2 max-h-48 space-y-2 overflow-auto text-sm">{empenhos.map((registro, index) => <li key={index}>{registro.unidade || 'Unidade não informada'} · {registro.tipo || 'Tipo não informado'} · Empenhado: {registro.quantidadeEmpenhada ?? 'não informado'} · Saldo: {registro.saldoEmpenho ?? 'não informado'}</li>)}</ul>)}
        </section>
        </>}
      </div>
    </aside>
  </div>;
}
