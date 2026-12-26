import type { Metadata } from "next";
import { SessionProvider } from "next-auth/react";
import { ToastProvider } from '@/components/Toast';
import "./globals.css";

export const metadata: Metadata = {
  title: "Atas app — Pesquisa de Atas de Registro de Preços para adesão",
  description: "Encontre itens de Atas de Registro de Preços passíveis de adesão: quem permite, quanto resta e se já há adesões autorizadas, direto das fontes oficiais, com base local de contingência e exportação para planilhas.",
};

// Force dynamic rendering for all pages
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <SessionProvider>
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
