import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Página não encontrada</h1>
      <p className="mt-2 text-slate-600">O endereço acessado não existe neste aplicativo.</p>
      <Link href="/buscar" className="mt-4 inline-block rounded-lg bg-blue-800 px-4 py-2 font-medium text-white">
        Ir para a pesquisa de atas
      </Link>
    </main>
  );
}
