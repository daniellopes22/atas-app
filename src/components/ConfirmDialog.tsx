/**
 * @module components/ConfirmDialog
 * Diálogo de confirmação do próprio aplicativo (substitui window.confirm),
 * com armadilha de foco, Escape para cancelar e retorno de foco ao fechar.
 */
'use client';

import { useRef } from 'react';
import { useFocusTrap } from './useFocusTrap';

export interface ConfirmDialogProps {
  titulo: string;
  mensagem: string;
  rotuloConfirmar?: string;
  rotuloCancelar?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ titulo, mensagem, rotuloConfirmar = 'Confirmar', rotuloCancelar = 'Cancelar', onConfirm, onCancel }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onCancel}>
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-titulo"
        aria-describedby="confirm-dialog-mensagem"
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
        onClick={event => event.stopPropagation()}
        onKeyDown={event => { if (event.key === 'Escape') onCancel(); }}
      >
        <h2 id="confirm-dialog-titulo" className="text-lg font-semibold text-slate-900">{titulo}</h2>
        <p id="confirm-dialog-mensagem" className="mt-2 text-sm leading-6 text-slate-700">{mensagem}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            {rotuloCancelar}
          </button>
          <button type="button" onClick={onConfirm} className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-medium text-white hover:bg-blue-900">
            {rotuloConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
