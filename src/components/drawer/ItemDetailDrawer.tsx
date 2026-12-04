'use client';

import { X, Copy, ExternalLink, CheckCircle, AlertCircle, Clock, Package, Building2, MapPin, DollarSign, AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ARPItem, FornecedorContato, SaldoAdesao } from '@/types';
import { cn } from '@/lib/utils';

interface ItemDetailDrawerProps {
  item: ARPItem | null;
  isOpen: boolean;
  onClose: () => void;
  onCopyContact: (contact: FornecedorContato) => void;
  onOpenLink: (url: string) => void;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleDateString('pt-BR');
  } catch {
    return dateStr;
  }
}

function daysUntil(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  const diff = target.getTime() - today.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

function getValidityBadge(days: number) {
  if (days < 0) return { color: 'bg-red-100 text-red-800', icon: AlertTriangle, label: `Vencida há ${Math.abs(days)} dias` };
  if (days <= 30) return { color: 'bg-red-100 text-red-800', icon: Clock, label: `${days} dias restantes` };
  if (days <= 90) return { color: 'bg-yellow-100 text-yellow-800', icon: Clock, label: `${days} dias restantes` };
  return { color: 'bg-green-100 text-green-800', icon: CheckCircle, label: `${days} dias restantes` };
}

export function ItemDetailDrawer({ item, isOpen, onClose, onCopyContact, onOpenLink }: ItemDetailDrawerProps) {
  if (!item || !isOpen) return null;

  const daysRemaining = daysUntil(item.dataVigenciaFinal);
  const validity = getValidityBadge(daysRemaining);
  const ValidityIcon = validity.icon;

  const saldo = item.saldoAdesao;
  const hasSaldo = saldo && saldo.saldoDisponivelOrgao > 0;
  const saldoDisponivel = saldo?.saldoDisponivelOrgao || 0;
  const saldoTotal = saldo?.quantidadeHomologada || 0;
  const limiteCarona = saldo?.limiteOrgaoCarona || 0;
  const jaAutorizado = saldo?.quantidadeAutorizada || 0;

  const progressPercent = saldoTotal > 0 ? Math.min(100, ((jaAutorizado + (hasSaldo ? saldoDisponivel : 0)) / saldoTotal) * 100) : 0;

  const fornecedor: FornecedorContato = {
    cnpj: item.niFornecedor || '',
    razaoSocial: item.nomeRazaoSocialFornecedor || '',
    email: item.contatoFornecedor?.email,
    telefone: item.contatoFornecedor?.telefone,
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 z-50 animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <div className="fixed right-0 top-0 h-full w-full max-w-3xl bg-white z-50 shadow-xl animate-slide-in flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-gray-200 p-4 flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                {item.tipoItem || 'Item'}
              </span>
              <span className="text-xs text-gray-500">PDM: {item.codigoPdm}</span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-gray-900 truncate pr-4">
              {item.descricaoItem}
            </h2>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </Button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {/* Status Bar */}
          <div className="grid grid-cols-3 gap-3">
            <div className={cn('p-3 rounded-lg border', daysRemaining < 0 ? 'bg-red-50 border-red-200' : daysRemaining <= 30 ? 'bg-red-50 border-red-200' : daysRemaining <= 90 ? 'bg-yellow-50 border-yellow-200' : 'bg-green-50 border-green-200')}>
              <div className="flex items-center gap-2">
                <ValidityIcon className={cn('w-5 h-5', daysRemaining < 0 ? 'text-red-600' : daysRemaining <= 30 ? 'text-red-600' : daysRemaining <= 90 ? 'text-yellow-600' : 'text-green-600')} />
                <div>
                  <p className="text-xs text-gray-500">Validade da Ata</p>
                  <p className="font-semibold text-sm">{validity.label}</p>
                  <p className="text-xs text-gray-500">Até {formatDate(item.dataVigenciaFinal)}</p>
                </div>
              </div>
            </div>

            <div className={cn('p-3 rounded-lg border', hasSaldo ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200')}>
              <div className="flex items-center gap-2">
                <div className={cn('w-5 h-5 flex items-center justify-center', hasSaldo ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600')}>
                  {hasSaldo ? <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" /></svg> : <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>}
                </div>
                <div>
                  <p className="text-xs text-gray-500">Saldo para Carona</p>
                  <p className="font-semibold text-sm">{hasSaldo ? saldoDisponivel : 0} de {limiteCarona} disponíveis</p>
                  <p className="text-xs text-gray-500">Limite 50%: {limiteCarona} | Já autorizado: {jaAutorizado}</p>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-lg border bg-gray-50 border-gray-200">
              <p className="text-xs text-gray-500">Preço Unitário</p>
              <p className="font-semibold text-lg">{formatCurrency(item.valorUnitarioAta || item.valorUnitario)}</p>
            </div>
          </div>

          {/* Progress Bar for Adesão */}
          {saldo && saldoTotal > 0 && (
            <div className="space-y-2 p-3 bg-gray-50 rounded-lg border">
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-600">Progresso da Adesão (Lei 14.133/2021 - Art. 86)</span>
                <span className="font-medium">{Math.round(progressPercent)}%</span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-green-500 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, progressPercent)}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-gray-500 mt-1">
                <span>0 ({jaAutorizado} autorizados)</span>
                <span>{limiteCarona} (Limite 50%)</span>
                <span>{saldoTotal} (Total)</span>
              </div>
            </div>
          )}

          {/* Specs Section */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
              <Package className="w-5 h-5 text-gray-500" />
              Especificações Técnicas
            </h3>
            <div className="bg-gray-50 rounded-lg p-4">
              <p className="text-sm text-gray-900 whitespace-pre-line line-clamp-none">{item.descricaoItem}</p>
            </div>

            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(item.descricaoItem)}>
                <Copy className="w-4 h-4" />
                Copiar Descrição
              </Button>
            </div>
          </div>

          {/* Supplier Card */}
          <div className="space-y-4 p-4 bg-blue-50 rounded-xl border border-blue-100">
            <h3 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
              <Building2 className="w-5 h-5 text-blue-600" />
              Fornecedor (via BrasilAPI)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">CNPJ</p>
                <p className="font-mono text-sm break-all">{fornecedor.cnpj || 'Não informado'}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Razão Social</p>
                <p className="text-sm break-all">{fornecedor.razaoSocial || 'Não informado'}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">E-mail</p>
                <p className="text-sm break-all">{fornecedor.email || 'Não informado'}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Telefone</p>
                <p className="text-sm">{fornecedor.telefone || 'Não informado'}</p>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onCopyContact(fornecedor)}>
                <Copy className="w-4 h-4" />
                Copiar Contato Formatado
              </Button>
              <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(fornecedor.cnpj || '')}>
                <Copy className="w-4 h-4" />
                Copiar CNPJ
              </Button>
            </div>
          </div>

          {/* Legal Summary */}
          <div className="space-y-3 p-4 bg-amber-50 rounded-xl border border-amber-100">
            <h3 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
              <AlertTriangle className="w-5 h-5 text-amber-600" />
              Resumo Legal - Lei 14.133/2021 (Art. 86)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Quantidade Total na Ata</p>
                <p className="font-semibold">{saldoTotal}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Limite Carona por Órgão (50%)</p>
                <p className="font-semibold">{limiteCarona}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Já Autorizado a Outros Órgãos</p>
                <p className="font-semibold">{jaAutorizado}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Saldo Global Restante</p>
                <p className="font-semibold">{saldo?.saldoGlobalRestante || 0}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Disponível para Seu Órgão</p>
                <p className="font-semibold text-green-700">{saldoDisponivel}</p>
              </div>
              <div className="bg-white p-3 rounded-lg border">
                <p className="text-xs text-gray-500">Status</p>
                <p className="font-semibold text-green-700">{hasSaldo ? 'Disponível para Adesão' : 'Sem Saldo Disponível'}</p>
              </div>
            </div>
            <p className="text-xs text-amber-800 mt-2">
              <strong>Art. 86, § 4º:</strong> Limite de 50% da quantidade homologada por órgão aderente.
              <strong>§ 5º:</strong> Saldo global = (quantidade homologada × 2) - quantidade já autorizada.
            </p>
          </div>

          {/* Links */}
          <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-200">
            <Button variant="outline" size="sm" disabled={!item.linkAtaPncp} onClick={() => item.linkAtaPncp && onOpenLink(item.linkAtaPncp)}>
              <ExternalLink className="w-4 h-4" />
              Ver Ata no PNCP
            </Button>
            <Button variant="outline" size="sm" disabled={!item.linkEditalPncp} onClick={() => item.linkEditalPncp && onOpenLink(item.linkEditalPncp)}>
              <ExternalLink className="w-4 h-4" />
              Ver Edital no PNCP
            </Button>
            <Button variant="outline" size="sm" disabled={!item.linkPropostaItem} onClick={() => item.linkPropostaItem && onOpenLink(item.linkPropostaItem)}>
              <ExternalLink className="w-4 h-4" />
              Ver Proposta no Comprasnet
            </Button>
          </div>
        </div>
        {/* Footer Actions */}
        <div className="sticky bottom-0 bg-white border-t border-gray-200 p-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    </>
  );
}