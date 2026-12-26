/**
 * @fileoverview Route Handler `/api/planilha/escrever` — Consulta abas (`GET`) e grava itens ARP (`POST`).
 *
 * @module app/api/planilha/escrever/route
 * @description Contrato HTTP:
 * - **GET**: Query `{ spreadsheetId, provider, driveId? }` (`spreadsheetQuerySchema`) -> `{ sheets: string[] }`.
 * - **POST**: Body `{ items, sheetType, spreadsheetId, sheetName, provider, driveId? }` (`spreadsheetWriteSchema`) -> `{ success, updatedRows, error? }`.
 * - **Auth**: Obrigatória via `getServerAccessToken` (`401`).
 */
import { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import { HttpGuardError, enforceRateLimit, enforceSameOrigin, readJsonBody } from '@/lib/httpGuard';
import { getServerAccessToken } from '@/lib/serverAuth';
import { spreadsheetQuerySchema, spreadsheetWriteSchema } from '@/lib/validation';
import { appendRowsToSheet, getExistingRows as getGoogleRows, getSpreadsheetSheets } from '@/lib/googleSheets';
import { ARPItem, SheetType } from '@/types';
import { appendRowsToExcel, getExistingRows as getExcelRows, getSpreadsheetSheets as getExcelSheets } from '@/lib/microsoftGraph';
import { duplicateIndexes } from '@/lib/sheetDuplicates';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Anexa até 100 itens ARP na aba institucional selecionada (Google Sheets ou Excel Online).
 *
 * @param {NextRequest} req - Requisição POST validada por `spreadsheetWriteSchema`
 * @returns {Promise<NextResponse>} Resultado da gravação `{ success, updatedRows?, error? }`
 */
export async function POST(req: NextRequest) {
  try {
    enforceRateLimit(req, 'escrever', 30);
    enforceSameOrigin(req);
    const accessToken = await getServerAccessToken(req);
    if (!accessToken) {
      return NextResponse.json(
        { error: 'Não autenticado' },
        { status: 401 }
      );
    }

    const parsed = spreadsheetWriteSchema.safeParse(await readJsonBody(req, 5 * 1024 * 1024));
    if (!parsed.success) return NextResponse.json({ error: 'Dados da planilha inválidos.' }, { status: 400 });
    const { items, sheetType, spreadsheetId, sheetName, provider, driveId, duplicateAction } = parsed.data as unknown as { items: ARPItem[]; sheetType: SheetType; spreadsheetId: string; sheetName: string; provider: 'google' | 'microsoft'; driveId?: string; duplicateAction: 'check' | 'skip' | 'include' };
    if (!(await getServerAccessToken(req, provider))) return NextResponse.json({ error: 'Sua conexão expirou ou pertence a outra conta. Entre novamente.' }, { status: 401 });

    const existingRows = provider === 'google'
      ? await getGoogleRows(accessToken, spreadsheetId, sheetName)
      : await getExcelRows(accessToken, spreadsheetId, sheetName, driveId);
    const duplicateIndices = duplicateIndexes(items, existingRows, sheetType);
    if (duplicateIndices.length && duplicateAction === 'check') {
      return NextResponse.json({
        duplicates: duplicateIndices.map(index => ({
          index, numeroAta: items[index].numeroAta, numeroItem: items[index].numeroItemAta,
        })),
      }, { status: 409 });
    }
    const toWrite = duplicateAction === 'skip'
      ? items.filter((_, index) => !duplicateIndices.includes(index))
      : items;
    if (toWrite.length === 0) return NextResponse.json({ success: true, updatedRows: 0 });

    let result;
    if (provider === 'google') {
      result = await appendRowsToSheet(
        accessToken,
        spreadsheetId,
        sheetName,
        toWrite,
        sheetType
      );
    } else if (provider === 'microsoft') {
      result = await appendRowsToExcel(
        accessToken,
        spreadsheetId,
        sheetName,
        toWrite,
        sheetType,
        driveId
      );
    } else {
      return NextResponse.json(
        { error: 'Provedor inválido' },
        { status: 400 }
      );
    }

    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof HttpGuardError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Erro ao escrever na planilha:', error);
    return NextResponse.json(
      { error: 'Não foi possível gravar na planilha agora.' },
      { status: 500 }
    );
  }
}

/**
 * Lista os nomes das abas disponíveis na planilha conectada.
 *
 * @param {NextRequest} req - Requisição GET com `spreadsheetId`, `provider` e `driveId` opcional
 * @returns {Promise<NextResponse>} `{ sheets: string[] }`
 */
export async function GET(req: NextRequest) {
  try {
    const accessToken = await getServerAccessToken(req);
    if (!accessToken) {
      return NextResponse.json(
        { error: 'Não autenticado' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const parsed = spreadsheetQuerySchema.safeParse({ spreadsheetId: searchParams.get('spreadsheetId'), provider: searchParams.get('provider'), driveId: searchParams.get('driveId') || undefined });
    if (!parsed.success) return NextResponse.json({ error: 'Dados da planilha inválidos.' }, { status: 400 });
    const { spreadsheetId, provider, driveId } = parsed.data;
    if (!(await getServerAccessToken(req, provider))) return NextResponse.json({ error: 'Sua conexão expirou ou pertence a outra conta. Entre novamente.' }, { status: 401 });

    let sheets: string[] = [];
    if (provider === 'google') {
      sheets = await getSpreadsheetSheets(accessToken, spreadsheetId);
    } else if (provider === 'microsoft') {
      sheets = await getExcelSheets(accessToken, spreadsheetId, driveId);
    }

    return NextResponse.json({ sheets });
  } catch (error: unknown) {
    console.error('Erro ao listar abas:', error);
    return NextResponse.json(
      { error: 'Não foi possível listar as abas agora.' },
      { status: 500 }
    );
  }
}