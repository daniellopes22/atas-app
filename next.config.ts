import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.ATAS_DESKTOP_BUILD === '1' ? { output: 'standalone' as const } : {}),
  turbopack: {
    root: process.cwd(),
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
        { key: 'Content-Security-Policy', value: `default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}; connect-src 'self' https://dadosabertos.compras.gov.br https://brasilapi.com.br https://graph.microsoft.com https://www.googleapis.com; font-src 'self' data:; frame-src 'self' https://accounts.google.com https://login.microsoftonline.com` },
      ],
    }];
  },
};

export default nextConfig;
