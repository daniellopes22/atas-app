/**
 * @module components/OnboardingCard
 * Primeira abertura guiada: explica o fluxo em quatro passos, é dispensável
 * e a dispensa fica lembrada localmente neste navegador.
 */
'use client';

import { useEffect, useState } from 'react';
import { Search, ShieldCheck, ListChecks, FileSpreadsheet, X } from 'lucide-react';

export const ONBOARDING_STORAGE_KEY = 'atas-app-onboarding-visto-v1';

const STEPS = [
  { icon: Search, titulo: '1. Descreva o que você precisa', texto: 'Digite a descrição e as especificações, por exemplo “microcomputador 16gb ssd”. Não precisa saber o CATMAT.' },
  { icon: ShieldCheck, titulo: '2. Veja quem permite adesão e quanto resta', texto: 'Cada item mostra se o órgão permite adesão, o quantitativo remanescente e se já há adesões autorizadas. O que a fonte não confirma aparece como não confirmado.' },
  { icon: ListChecks, titulo: '3. Monte sua seleção', texto: 'Marque os itens de interesse e informe a quantidade que seu órgão pretende solicitar.' },
  { icon: FileSpreadsheet, titulo: '4. Exporte para a planilha', texto: 'Baixe em Excel/LibreOffice, copie para colar ou inclua na planilha online conectada.' },
];

export function OnboardingCard() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (!window.localStorage.getItem(ONBOARDING_STORAGE_KEY)) setVisible(true);
      } catch {
        setVisible(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, new Date().toISOString());
    } catch {
      // Sem armazenamento local, o cartão volta na próxima abertura; nada quebra.
    }
  };

  return (
    <section aria-labelledby="onboarding-titulo" className="rounded-xl border border-blue-200 bg-blue-50 p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="onboarding-titulo" className="text-base font-semibold text-slate-900">Como funciona, em quatro passos</h2>
          <p className="mt-1 text-sm text-slate-700">O sistema deve facilitar o trabalho do agente: você descreve, ele confere adesão e saldo direto nas fontes oficiais.</p>
        </div>
        <button type="button" onClick={dismiss} aria-label="Fechar explicação inicial" className="rounded-lg p-1.5 text-slate-600 hover:bg-blue-100">
          <X className="h-5 w-5" />
        </button>
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(step => (
          <li key={step.titulo} className="rounded-lg bg-white p-3 shadow-sm">
            <step.icon className="h-5 w-5 text-blue-800" aria-hidden="true" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">{step.titulo}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">{step.texto}</p>
          </li>
        ))}
      </ol>
      <button type="button" onClick={dismiss} className="mt-4 rounded-lg bg-blue-800 px-4 py-2 text-sm font-medium text-white hover:bg-blue-900">
        Entendi, começar a pesquisar
      </button>
    </section>
  );
}
