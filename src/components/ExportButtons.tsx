/**
 * @fileoverview Barra fixa de ações de exportação para itens selecionados (nuvem, .xlsx e clipboard).
 *
 * @module components/ExportButtons
 */
'use client';

import { useState } from 'react';
import { ARPItem, ConnectedSpreadsheet, SheetType } from '@/types';
import { mapToConsumoRow, mapToPermanenteRow, mapToContratoRow } from '@/lib/sheetMapping';
import { downloadBlob as downloadExcel } from '@/lib/download';
import { Download, Clipboard, Check, Loader2, AlertCircle, FileSpreadsheet, X, ChevronDown } from 'lucide-react';
import ExistingSpreadsheetUpdate from './ExistingSpreadsheetUpdate';
import { escolherPlanilhaAbrir, escolherPlanilhaSalvar, gravarPlanilhaLocal, isDesktopApp, lerPlanilhaLocal } from '@/lib/desktop';
import { useToast } from './Toast';
import { useFocusTrap } from './useFocusTrap';
import { useRef } from 'react';

/** Propriedades de {@link ExportButtons} */
interface ExportButtonsProps {
  /** Itens selecionados prontos para exportação */
  selectedItems: ARPItem[];
  /** Aba de destino ativa (`consumo | permanente | contratos`) */
  sheetType: SheetType;
  /** Dispara gravação dos itens selecionados na planilha conectada */
  onWriteToSpreadsheet: () => Promise<boolean>;
  /** Metadados da planilha conectada (ou `null`) */
  connectedSpreadsheet: ConnectedSpreadsheet | null;
  /** Indica se há planilha conectada na sessão */
  isConnected: boolean;
  /** Atualiza a aba de destino selecionada */
  onSheetTypeChange: (type: SheetType) => void;
  /** Limpa todos os checkboxes selecionados */
  onClearSelection?: () => void;
  /** Acrescenta itens importados à cesta sem duplicar os já selecionados */
  onImportItems: (items: ARPItem[]) => { added: number; duplicates: number };
}

/**
 * Barra flutuante de exportação com cópia TSV (Excel/Sheets), gravação em nuvem e download `.xlsx`.
 *
 * @param {ExportButtonsProps} props
 * @returns {JSX.Element}
 */
export default function ExportButtons({
  selectedItems,
  sheetType,
  onWriteToSpreadsheet,
  connectedSpreadsheet,
  isConnected,
  onSheetTypeChange,
  onClearSelection,
  onImportItems,
}: ExportButtonsProps) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [writeStatus, setWriteStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [downloadStatus, setDownloadStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [copyRowOpen, setCopyRowOpen] = useState(false);
  const [copyRow, setCopyRow] = useState('');
  const [copyRowError, setCopyRowError] = useState('');
  const copyDialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(copyDialogRef, copyRowOpen);
  const { showToast } = useToast();

  const handleCopy = async () => {
    try {
      const requestedRow = copyRow;
      if (!/^[3-9]\d*$|^1\d+$|^2\d+$/.test(requestedRow.trim())) {
        setCopyRowError('Informe um número de linha válido, a partir da linha 3. Nada foi copiado ainda.');
        return;
      }
      setCopyRowError('');
      const firstRow = Number(requestedRow);
      if (!Number.isSafeInteger(firstRow)) throw new Error('Número de linha inválido.');
      const rows = sheetType === 'consumo'
          ? selectedItems.map((item, index) => mapToConsumoRow(item, firstRow + index))
        : sheetType === 'permanente'
          ? selectedItems.map((item, index) => mapToPermanenteRow(item, firstRow + index))
          : selectedItems.map((item, index) => mapToContratoRow(item, firstRow + index));

      const columnCount = sheetType === 'contratos' ? 24 : 23;
      const dataLines = rows.map(row => 
        Object.values(row).slice(0, columnCount).map(v => {
          let text = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
          if (text.startsWith('=')) text = text.replace(/,/g, ';');
          return /[\t\r\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        }
        ).join('\t')
      );
      
      const tabText = dataLines.join('\n');
      await navigator.clipboard.writeText(tabText);
      setCopyRowOpen(false);
      showToast('success', 'Itens copiados. Cole na planilha com Ctrl+V a partir da linha informada.');
      setCopyStatus('success');
      setTimeout(() => setCopyStatus('idle'), 3000);
    } catch (error) {
      showToast('error', `Não foi possível copiar os itens. Sua seleção continua intacta; tente de novo ou baixe o arquivo. ${error instanceof Error ? error.message : ''}`.trim(), 8000);
      setCopyStatus('error');
      setTimeout(() => setCopyStatus('idle'), 3000);
    }
  };

  const handleWriteToSpreadsheet = async () => {
    setWriteStatus('loading');
    try {
      const written = await onWriteToSpreadsheet();
      setWriteStatus(written ? 'success' : 'idle');
      setTimeout(() => setWriteStatus('idle'), 3000);
    } catch {
      setWriteStatus('error');
      setTimeout(() => setWriteStatus('idle'), 3000);
    }
  };

  const handleDownload = async () => {
    setDownloadStatus('loading');
    try {
      const { exportToExcel } = await import('@/lib/excelExport');
      const blob = await exportToExcel(selectedItems, sheetType);
      downloadExcel(blob, `atas-${sheetType}-${new Date().toISOString().split('T')[0]}.xlsx`);
      setDownloadStatus('success');
      setTimeout(() => setDownloadStatus('idle'), 3000);
    } catch (error) {
      showToast('error', `Não foi possível gerar o Excel. Sua seleção continua intacta; tente de novo ou copie para colar. ${error instanceof Error ? error.message : ''}`.trim(), 8000);
      setDownloadStatus('error');
      setTimeout(() => setDownloadStatus('idle'), 3000);
    }
  };

  const handleDownloadOds = async () => {
    setDownloadStatus('loading');
    try {
      const { exportToOds } = await import('@/lib/odsExport');
      const blob = await exportToOds(selectedItems, sheetType);
      downloadExcel(blob, `atas-${sheetType}-${new Date().toISOString().split('T')[0]}.ods`);
      setDownloadStatus('success');
      setTimeout(() => setDownloadStatus('idle'), 3000);
    } catch (error) {
      showToast('error', `Não foi possível gerar a planilha ODS. Sua seleção continua intacta; tente o Excel ou copie para colar. ${error instanceof Error ? error.message : ''}`.trim(), 8000);
      setDownloadStatus('error');
      setTimeout(() => setDownloadStatus('idle'), 3000);
    }
  };


  const [localStatus, setLocalStatus] = useState<'idle' | 'loading'>('idle');
  const noAplicativoDeMesa = isDesktopApp();

  // Fase 4: no aplicativo de mesa, grava direto no caminho indicado,
  // com cópia de segurança; no navegador, vale baixar/importar cópia.
  const handleSalvarNaMinhaPlanilha = async () => {
    setLocalStatus('loading');
    try {
      const caminho = await escolherPlanilhaSalvar(`atas-${sheetType}-${new Date().toISOString().split('T')[0]}.xlsx`);
      if (!caminho) return;
      const blob = caminho.toLowerCase().endsWith('.ods')
        ? await (await import('@/lib/odsExport')).exportToOds(selectedItems, sheetType)
        : await (await import('@/lib/excelExport')).exportToExcel(selectedItems, sheetType);
      const resultado = await gravarPlanilhaLocal(caminho, blob);
      showToast('success', resultado.backup
        ? `Planilha gravada em ${resultado.caminho}. Cópia de segurança do arquivo anterior: ${resultado.backup}.`
        : `Planilha gravada em ${resultado.caminho}.`);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Não foi possível gravar a planilha.', 8000);
    } finally {
      setLocalStatus('idle');
    }
  };

  const handleAbrirPlanilhaParaAtualizar = async () => {
    setLocalStatus('loading');
    try {
      const caminho = await escolherPlanilhaAbrir();
      if (!caminho) return;
      const buffer = await lerPlanilhaLocal(caminho);
      const resultado = caminho.toLowerCase().endsWith('.ods')
        ? await (await import('@/lib/existingOds')).updateExistingOds(buffer, sheetType, selectedItems, 'append')
        : await (await import('@/lib/existingXlsx')).updateExistingXlsx(buffer, sheetType, selectedItems, 'append');
      if (!resultado.appended && !resultado.replaced) {
        showToast('error', 'Nenhum item pôde ser incluído ou atualizado com segurança; a planilha não foi alterada.', 8000);
        return;
      }
      const gravacao = await gravarPlanilhaLocal(caminho, resultado.blob);
      showToast('success', `Planilha atualizada: ${resultado.appended} incluído(s), ${resultado.replaced} atualizado(s), ${resultado.skipped} já presente(s).${gravacao.backup ? ` Cópia de segurança: ${gravacao.backup}.` : ''}`);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Não foi possível atualizar a planilha.', 8000);
    } finally {
      setLocalStatus('idle');
    }
  };

  const selectedCount = selectedItems.length;

  if (selectedCount === 0) {
    return (
      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
        <p className="font-medium text-slate-900">Sua seleção está vazia.</p>
        <p className="mt-1">Pesquise pela descrição acima, confira quem permite adesão e quanto resta, e marque os itens de interesse. Ou importe uma planilha existente para começar a cesta.</p>
        <label className="mt-3 inline-flex items-center gap-2">
          Aba da planilha
          <select value={sheetType} onChange={(event) => onSheetTypeChange(event.target.value as SheetType)} className="rounded-lg border px-3 py-2">
            <option value="consumo">Mat. Consumo</option><option value="permanente">Mat. Permanente</option><option value="contratos">Contratos</option>
          </select>
        </label>
        <ExistingSpreadsheetUpdate items={selectedItems} sheetType={sheetType} onImportItems={onImportItems} />
      </div>
    );
  }

  return (
    <div className="sticky bottom-0 z-30 mt-4 rounded-xl border border-blue-200 bg-white/95 px-4 py-3 shadow-xl backdrop-blur flex flex-wrap items-center gap-3">
      <span className="text-sm font-medium text-slate-700">
        {selectedCount} item(s) selecionado(s) para <span className="text-blue-600">
          {sheetType === 'consumo' ? 'Atas - Mat. Consumo' : sheetType === 'permanente' ? 'Atas - Mat. Permanente' : 'Atas - Contratos'}
        </span>
      </span>
      <label className="flex items-center gap-2 text-sm text-slate-700">Destino
      <select value={sheetType} onChange={(event) => onSheetTypeChange(event.target.value as SheetType)} aria-label="Aba de destino" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
        <option value="consumo">Mat. Consumo</option><option value="permanente">Mat. Permanente</option><option value="contratos">Contratos</option>
      </select>
      </label>
      
      <div className="flex flex-wrap items-center gap-2 ml-auto">
        {onClearSelection && (
          <button
            onClick={onClearSelection}
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-50"
          >
            <X className="w-3 h-3" /> Limpar
          </button>
        )}
        <button
          onClick={handleWriteToSpreadsheet}
          disabled={writeStatus === 'loading'}
          className="flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-white transition-colors hover:bg-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          title={isConnected ? `Inserir na planilha "${connectedSpreadsheet?.name}"` : 'Conectar ou selecionar uma planilha online'}
        >
          {writeStatus === 'loading' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : writeStatus === 'success' ? (
            <Check className="w-4 h-4" />
          ) : (
            <>
              <FileSpreadsheet className="w-4 h-4" />
              <span>{isConnected ? 'Incluir na planilha' : 'Conectar planilha online'}</span>
            </>
          )}
        </button>


        {noAplicativoDeMesa && (
          <>
            <button type="button" onClick={() => void handleSalvarNaMinhaPlanilha()} disabled={localStatus === 'loading'}
              className="flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
              {localStatus === 'loading' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
              Salvar na minha planilha
            </button>
            <button type="button" onClick={() => void handleAbrirPlanilhaParaAtualizar()} disabled={localStatus === 'loading'}
              className="flex items-center gap-2 rounded-lg border border-emerald-700 px-4 py-2 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50">
              Abrir planilha para atualizar
            </button>
          </>
        )}
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            {downloadStatus === 'loading' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Baixar arquivo
            <ChevronDown className="h-4 w-4" />
          </summary>
          <div className="absolute right-0 z-10 mt-2 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
            <button type="button" onClick={handleDownload} disabled={downloadStatus === 'loading'} className="block w-full rounded px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">Planilha Excel (.xlsx)</button>
            <button type="button" onClick={handleDownloadOds} disabled={downloadStatus === 'loading'} className="block w-full rounded px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">Planilha LibreOffice (.ods)</button>
          </div>
        </details>
        <button
          onClick={() => { setCopyRowError(''); setCopyRowOpen(true); }}
          disabled={copyStatus === 'loading'}
          className="flex items-center gap-2 px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          title="Copiar dados tabulados para colar no Sheets/Excel (Ctrl+V)"
        >
          {copyStatus === 'success' ? (
            <>
              <Check className="w-4 h-4" />
              <span>Copiado!</span>
            </>
          ) : copyStatus === 'error' ? (
            <>
              <AlertCircle className="w-4 h-4" />
              <span>Erro</span>
            </>
          ) : (
            <>
              <Clipboard className="w-4 h-4" />
              <span>Copiar para colar</span>
            </>
          )}
        </button>
      </div>
      <ExistingSpreadsheetUpdate items={selectedItems} sheetType={sheetType} onImportItems={onImportItems} />
      {!isConnected && <p className="w-full text-xs text-slate-600">Nenhuma planilha online conectada. Você pode baixar o arquivo ou copiar para colar agora; para incluir direto na planilha, use “Conectar planilha online”.</p>}
      {copyRowOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setCopyRowOpen(false)}>
          <div ref={copyDialogRef} role="dialog" aria-modal="true" aria-labelledby="copiar-linha-titulo" className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl" onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') setCopyRowOpen(false); }}>
            <h2 id="copiar-linha-titulo" className="text-lg font-semibold text-slate-900">Copiar para colar na planilha</h2>
            <label className="mt-3 block text-sm text-slate-700" htmlFor="linha-colagem">Em qual linha você vai colar os itens? Informe o número da primeira linha vazia.</label>
            <input id="linha-colagem" inputMode="numeric" autoFocus value={copyRow} onChange={event => setCopyRow(event.target.value.replace(/\D/g, ''))} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="Ex.: 3" />
            {copyRowError && <p role="alert" className="mt-2 text-sm text-rose-700">{copyRowError}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setCopyRowOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
              <button type="button" onClick={() => void handleCopy()} className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-medium text-white hover:bg-blue-900">Copiar itens</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}