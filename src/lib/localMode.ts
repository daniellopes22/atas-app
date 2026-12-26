/**
 * @module lib/localMode
 * Reconhecimento do modo local/portátil (localhost) sem login.
 */
import { NextRequest } from 'next/server';

const LOCAL_HOST = 'localhost:3000';
const LOCAL_ORIGIN = `http://${LOCAL_HOST}`;

export function isLocalDesktopRequest(request: NextRequest): boolean {
  return process.env.ATAS_DESKTOP_LOCAL_ONLY === '1' &&
    request.headers.get('host') === LOCAL_HOST &&
    request.headers.get('origin') === LOCAL_ORIGIN;
}

export function isLocalDesktopHost(request: NextRequest): boolean {
  return process.env.ATAS_DESKTOP_LOCAL_ONLY === '1' &&
    request.headers.get('host') === LOCAL_HOST;
}
