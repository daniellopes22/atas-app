'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Algo não funcionou</h1>
      <p className="mt-2 text-slate-600">A página encontrou um erro. Tente novamente; se persistir, feche e reabra o aplicativo.</p>
      <button type="button" onClick={reset} className="mt-4 rounded-lg bg-blue-800 px-4 py-2 font-medium text-white">
        Tentar novamente
      </button>
    </main>
  );
}
