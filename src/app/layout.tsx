import type { Metadata } from "next";
import { SessionProvider } from "next-auth/react";
import { ToastProvider } from '@/components/Toast';
import "./globals.css";

export const metadata: Metadata = {
  title: "Pesquisa de Atas RP - Compras.gov.br",
  description: "Consulta de Atas de Registro de Preços com integração ao Google Sheets e Excel Online",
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
