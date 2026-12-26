'use client';

import { useRef, useState } from 'react';
import type { ARPItem, SheetType } from '@/types';
import { downloadBlob as downloadExcel } from '@/lib/download';
import { itemSelectionKey } from '@/lib/itemSelection';
import type { ExistingSheetIssue } from '@/lib/existingSheetIdentity';

interface ImportResult {
  added: number;
  duplicates: number;
}

interface LocalWritable {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort?: () => Promise<void>;
}

interface LocalFileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<LocalWritable>;
}

interface FilePickerWindow extends Window {
  showOpenFilePicker?: (options?: unknown) => Promise<LocalFileHandle[]>;
  showSaveFilePicker?: (options?: unknown) => Promise<LocalFileHandle>;
}

async function writeFile(handle: LocalFileHandle, blob: Blob): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (error) {
    await writable.abort?.();
    throw error;
  }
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
  const [fileHandle, setFileHandle] = useState<LocalFileHandle | null>(null);
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [reviewedSelection, setReviewedSelection] = useState('');
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<Array<{ label: string; reason: string }>>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectionKey = JSON.stringify([sheetType, items.map(itemSelectionKey).sort()]);
  const reviewedUnidentifiedRows = reviewedSelection === selectionKey;

  async function openExisting() {
    setError('');
    setMessage('');
    const pickerWindow = window as FilePickerWindow;
    if (!pickerWindow.showOpenFilePicker) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const [handle] = await pickerWindow.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'Planilha Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }],
      });
      if (!handle) return;
      const openedFile = await handle.getFile();
      setFile(openedFile);
      setFileHandle(handle);
      setReviewedSelection('');
      setIssues([]);
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) {
        setError(reason instanceof Error ? reason.message : 'Não foi possível abrir a planilha.');
      }
    }
  }

  async function createNew() {
    setWorking(true);
    setMessage('');
    setError('');
    try {
      const pickerWindow = window as FilePickerWindow;
      if (pickerWindow.showSaveFilePicker) {
        const handle = await pickerWindow.showSaveFilePicker({
          suggestedName: 'Controle-de-Atas.xlsx',
          types: [{ description: 'Planilha Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }],
        });
        const { exportStandardWorkbook } = await import('@/lib/excelExport');
        const blob = await exportStandardWorkbook(items, sheetType);
        await writeFile(handle, blob);
        setMessage('Nova planilha criada e salva no local escolhido.');
      } else {
        const { exportStandardWorkbook } = await import('@/lib/excelExport');
        const blob = await exportStandardWorkbook(items, sheetType);
        downloadExcel(blob, 'Controle-de-Atas.xlsx');
        setMessage('Nova planilha criada. Escolha onde salvar o arquivo baixado.');
      }
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) {
        setError(reason instanceof Error ? reason.message : 'Não foi possível criar a planilha.');
      }
    } finally {
      setWorking(false);
    }
  }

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
        if (fileHandle) {
          await writeFile(fileHandle, result.blob);
          setFile(await fileHandle.getFile());
          setMessage(`Arquivo original salvo: ${result.appended} incluído(s), ${result.replaced} atualizado(s) e ${result.skipped} não alterado(s).`);
        } else {
          downloadExcel(result.blob, `${file.name.replace(/\.(xlsx|ods)$/i, '')}-atualizada.${extension}`);
          setMessage(`Cópia gerada: ${result.appended} incluído(s), ${result.replaced} atualizado(s) e ${result.skipped} não alterado(s).`);
        }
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
    <section className="w-full rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 shadow-sm" aria-label="Gerenciar planilha no computador">
      <h3 className="text-base font-semibold text-slate-900">Minha planilha do computador</h3>
      <p className="mt-1 text-slate-600">Crie um arquivo novo ou abra um Excel existente. Seus arquivos são processados localmente no navegador.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h4 className="font-semibold text-slate-900">Criar uma planilha nova</h4>
          <p className="mt-1 text-slate-600">Inclui o modelo completo e os {items.length} item(ns) selecionado(s), se houver.</p>
          <button type="button" onClick={createNew} disabled={working} className="mt-3 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
            {working ? 'Preparando arquivo…' : 'Criar nova planilha Excel'}
          </button>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h4 className="font-semibold text-slate-900">Abrir uma planilha existente</h4>
          <p className="mt-1 text-slate-600">Em Chrome/Edge, o arquivo escolhido pode ser salvo diretamente. Outros navegadores baixam uma cópia atualizada.</p>
          <button type="button" onClick={() => void openExisting()} disabled={working} className="mt-3 rounded-lg border border-emerald-700 px-4 py-2 font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">
            Abrir planilha do computador
          </button>
          <input ref={element => { fileInputRef.current = element; }} type="file" accept=".xlsx,.ods" hidden disabled={working} onChange={event => {
            setFile(event.target.files?.[0] ?? null);
            setFileHandle(null);
            setReviewedSelection('');
            setMessage('');
            setError('');
            setIssues([]);
          }} />
        </div>
      </div>
      {file && <div className="mt-4 rounded-lg border border-slate-200 p-4">
        <p className="font-medium">Arquivo aberto: <span className="font-normal">{file.name}</span></p>
        <p className="mt-1 text-xs text-slate-600">
          {items.length ? fileHandle ? 'As alterações serão gravadas neste arquivo.' : 'O arquivo original será preservado; as alterações serão baixadas como uma cópia.' : 'Você pode importar os itens da aba escolhida para a lista de seleção.'}
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {items.length > 0 && <label className="flex flex-col gap-1 font-medium">
            Tratamento de itens já existentes
            <select value={mode} disabled={working} onChange={event => setMode(event.target.value === 'replace' ? 'replace' : 'append')} className="rounded border border-slate-300 bg-white px-3 py-2 font-normal">
              <option value="append">Acrescentar sem repetir</option>
              <option value="replace">Atualizar coincidências identificadas</option>
            </select>
          </label>}
          {items.length > 0 && <button type="button" onClick={update} disabled={working} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
            {working ? 'Salvando planilha…' : fileHandle ? 'Salvar no arquivo original' : 'Baixar cópia atualizada'}
          </button>}
          <button type="button" onClick={importItems} disabled={working} className="rounded-lg border border-blue-800 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50">
            {working ? 'Lendo planilha…' : 'Importar itens para a seleção'}
          </button>
        </div>
      </div>}
      <p className="mt-3 text-xs text-slate-600">Fórmulas e abas existentes são preservadas. Linhas sem identificação suficiente são listadas para conferência; arquivos acima de 20 MB não são processados.</p>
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
    </section>
  );
}
