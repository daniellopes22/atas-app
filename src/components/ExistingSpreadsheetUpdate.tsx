'use client';

import { useState } from 'react';
import type { ARPItem, SheetType } from '@/types';
import { downloadExcel } from '@/lib/excelExport';
import { itemSelectionKey } from '@/lib/itemSelection';
import type { ExistingSheetIssue } from '@/lib/existingSheetIdentity';

interface ImportResult {
  added: number;
  duplicates: number;
}

const issueText: Record<ExistingSheetIssue['reason'], string> = {
  duplicate: 'já identificado na planilha',
  ambiguous: 'identificação ambígua; confira órgão, ata, item e fornecedor',
  incomplete: 'faltam dados para identificação',
  protected: 'contém células agrupadas, vínculos ou fórmulas que devem ser preservados',
};

export default function ExistingSpreadsheetUpdate({
  items, sheetType, onImportItems,
}: {
  items: ARPItem[];
  sheetType: SheetType;
  onImportItems: (items: ARPItem[]) => ImportResult;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [reviewedSelection, setReviewedSelection] = useState('');
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Array<{ label: string; reason: string }>>([]);
  const selectionKey = JSON.stringify([sheetType, items.map(itemSelectionKey).sort()]);
  const reviewedUnidentifiedRows = reviewedSelection === selectionKey;

  async function update() {
    if (!file) {
      setError('Escolha uma planilha para atualizar.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Escolha uma planilha de até 20 MB.');
      return;
    }
    const extension = file.name.toLowerCase().match(/\.(xlsx|ods)$/)?.[1];
    if (extension !== 'xlsx' && extension !== 'ods') {
      setError('Escolha um arquivo Excel (.xlsx) ou LibreOffice (.ods).');
      return;
    }
    setWorking(true);
    setMessage('');
    setError('');
    setIssues([]);
    try {
      const buffer = await file.arrayBuffer();
      const result = extension === 'xlsx'
        ? await (await import('@/lib/existingXlsx')).updateExistingXlsx(buffer, sheetType, items, mode, reviewedUnidentifiedRows)
        : await (await import('@/lib/existingOds')).updateExistingOds(buffer, sheetType, items, mode, reviewedUnidentifiedRows);
      if (result.appended || result.replaced) {
        downloadExcel(result.blob, `${file.name.replace(/\.(xlsx|ods)$/i, '')}-atualizada.${extension}`);
        setMessage(`Cópia gerada: ${result.appended} incluído(s), ${result.replaced} atualizado(s) e ${result.skipped} não alterado(s).`);
      } else {
        setMessage('Nenhuma cópia foi gerada: nenhum item pôde ser alterado com segurança.');
      }
      setIssues(result.issues.map(issue => ({
        label: `Ata ${items[issue.index].numeroAta}, item ${items[issue.index].numeroItem}`,
        reason: issueText[issue.reason],
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível atualizar a planilha. O arquivo original não foi alterado.');
    } finally {
      setWorking(false);
    }
  }

  async function importItems() {
    if (!file) {
      setError('Escolha uma planilha para importar.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Escolha uma planilha de até 20 MB.');
      return;
    }
    const extension = file.name.toLowerCase().match(/\.(xlsx|ods)$/)?.[1];
    if (extension !== 'xlsx' && extension !== 'ods') {
      setError('Escolha um arquivo Excel (.xlsx) ou LibreOffice (.ods).');
      return;
    }
    setWorking(true);
    setMessage('');
    setError('');
    setIssues([]);
    try {
      const { importExistingSpreadsheet } = await import('@/lib/existingSpreadsheetImport');
      const result = await importExistingSpreadsheet(await file.arrayBuffer(), sheetType, extension);
      if (result.items.length === 0) {
        setMessage('Nenhuma linha identificável foi encontrada para incluir na cesta.');
      } else {
        const imported = onImportItems(result.items);
        setMessage(`${imported.added} item(ns) incluído(s) na cesta; ${imported.duplicates} já estavam selecionados.`);
      }
      setIssues(result.skippedRows.slice(0, 20).map(row => ({
        label: `Linha ${row}`,
        reason: 'dados insuficientes para identificar a ata, o item, a UASG e a descrição',
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível ler a planilha. O arquivo original não foi alterado.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <details className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
      <summary className="cursor-pointer font-semibold text-blue-800">Atualizar planilha existente</summary>
      <p className="mt-2">{items.length ? 'Será baixada uma cópia; o arquivo escolhido não será alterado. As linhas sem identificação suficiente ou com células agrupadas serão preservadas para conferência manual.' : 'A importação lê somente a aba escolhida e acrescenta os itens identificados à cesta.'}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 font-medium">
          Planilha Excel ou LibreOffice
          <input type="file" accept=".xlsx,.ods" disabled={working} onChange={event => {
            setFile(event.target.files?.[0] ?? null);
            setReviewedSelection('');
            setMessage('');
            setError('');
            setIssues([]);
          }} className="max-w-full font-normal" />
        </label>
        {items.length > 0 && <label className="flex flex-col gap-1 font-medium">
          Tratamento dos itens existentes
          <select value={mode} disabled={working} onChange={event => setMode(event.target.value === 'replace' ? 'replace' : 'append')} className="rounded border border-slate-300 bg-white px-3 py-2 font-normal">
            <option value="append">Acrescentar sem repetir</option>
            <option value="replace">Atualizar coincidências identificadas</option>
          </select>
        </label>}
        {items.length > 0 && <button type="button" onClick={update} disabled={working} className="rounded-lg bg-blue-800 px-4 py-2 font-semibold text-white hover:bg-blue-900 disabled:opacity-50">
          {working ? 'Preparando cópia…' : 'Baixar cópia atualizada'}
        </button>}
        <button type="button" onClick={importItems} disabled={working} className="rounded-lg border border-blue-800 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50">
          {working ? 'Lendo planilha…' : 'Incluir linhas na cesta'}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-600">Fórmulas não são usadas como identificadores; linhas incompletas são listadas para conferência.</p>
      {items.length > 0 && <label className="mt-3 flex items-start gap-2">
        <input type="checkbox" checked={reviewedUnidentifiedRows} disabled={working} onChange={event => setReviewedSelection(event.target.checked ? selectionKey : '')} className="mt-1" />
        <span>Conferi na planilha original que as linhas sem número de ata e sem número de item não duplicam os itens selecionados.</span>
      </label>}
      {message && <p role="status" className="mt-2 text-emerald-800">{message}</p>}
      {error && <p role="alert" className="mt-2 text-rose-800">{error}</p>}
      {issues.length > 0 && (
        <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-amber-950">
          <p>Itens não alterados:</p>
          <ul className="ml-5 list-disc">
            {issues.map((issue, index) => <li key={index}>{issue.label}: {issue.reason}.</li>)}
          </ul>
        </div>
      )}
    </details>
  );
}
