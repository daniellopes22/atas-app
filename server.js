/* eslint-disable @typescript-eslint/no-require-imports -- Este servidor é executado em CommonJS pelo Node. */
const { randomBytes } = require('node:crypto');
const { createServer } = require('node:http');
const { loadEnvConfig } = require('@next/env');
const next = require('next');

loadEnvConfig(process.cwd());
const desktopLocal = process.env.ATAS_DESKTOP_LOCAL_ONLY === '1';
const hostname = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const desktopVerification = process.env.ATAS_DESKTOP_VERIFY === '1';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválida.');
if (process.env.ATAS_DESKTOP_LOCAL_ONLY === '1' && !desktopVerification && (hostname !== '127.0.0.1' || port !== 3000)) {
  throw new Error('O modo local exige endereço 127.0.0.1 e porta 3000.');
}
process.env.HOSTNAME = hostname;
if (!process.env.NEXTAUTH_SECRET && process.env.AUTH_SECRET) process.env.NEXTAUTH_SECRET = process.env.AUTH_SECRET;
if (!process.env.NEXTAUTH_SECRET) {
  if (hostname !== '127.0.0.1') throw new Error('Configure AUTH_SECRET ou NEXTAUTH_SECRET antes de disponibilizar o serviço na rede.');
  process.env.NEXTAUTH_SECRET = randomBytes(32).toString('base64');
  if (!desktopLocal) console.warn('Uma chave temporária foi criada para esta execução; sessões serão encerradas ao reiniciar.');
}
const app = next({ dev: false, hostname, port });
const handler = app.getRequestHandler();
app.prepare().then(() => {
  createServer((request, response) => handler(request, response)).listen(port, hostname, () => {
    if (!desktopLocal) console.log(`Aplicativo disponível em http://${hostname}:${port}`);
  });
}).catch(error => {
  if (!desktopLocal) console.error('Não foi possível iniciar o aplicativo:', error);
  process.exitCode = 1;
});
