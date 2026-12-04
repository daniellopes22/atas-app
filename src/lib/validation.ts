/**
 * @fileoverview Contratos de validação Zod (fail-closed) compartilhados por todas as API Routes.
 *
 * @module lib/validation
 * @description Garante integridade de entradas na fronteira HTTP (parâmetros de busca,
 * identificadores PNCP, IDs de planilhas contra path traversal/SSRF e limites de batch).
 */
import { z } from 'zod';

/** IDs do Graph também podem conter `!`; nenhum separador de caminho é permitido. */
const safeId = z.string().regex(/^[A-Za-z0-9_!-]{1,200}$/);

/** Provedor de planilhas em nuvem suportado */
export const providerSchema = z.enum(['google', 'microsoft']);

/** Tipo lógico da aba de destino */
export const sheetTypeSchema = z.enum(['consumo', 'permanente', 'contratos']);

/** Nome exato da aba institucional permitido para escrita */
export const sheetNameSchema = z.enum(['Atas - Mat. Consumo', 'Atas - Mat. Permanente', 'Atas - Contratos']);

/** Schema de validação de `POST /api/atas/buscar` */
export const searchSchema = z.object({
  codigoPdm: z.preprocess(v => v === '' ? undefined : v, z.string().regex(/^\d{1,12}$/).optional()),
  codigoCatmat: z.preprocess(v => v === '' ? undefined : v, z.string().regex(/^\d{1,12}$/).optional()),
  codigoUnidadeGerenciadoraFiltro: z.preprocess(v => v === '' ? undefined : v, z.string().regex(/^\d{1,12}$/).optional()),
  palavraChave: z.preprocess(v => typeof v === 'string' && !v.trim() ? undefined : v, z.string().trim().min(1).max(160).optional()),
  uf: z.preprocess(v => v === '' ? undefined : v, z.enum(['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']).optional()),
  esfera: z.array(z.enum(['F', 'E', 'M'])).min(1).max(3).refine(values => new Set(values).size === values.length).default(['F']),
  dataVigenciaInicialMin: z.preprocess(v => v === '' ? undefined : v, z.string().date().optional()),
  dataVigenciaInicialMax: z.preprocess(v => v === '' ? undefined : v, z.string().date().optional()),
  dataVigenciaFinalMin: z.preprocess(v => v === '' ? undefined : v, z.string().date().optional()),
  dataVigenciaFinalMax: z.preprocess(v => v === '' ? undefined : v, z.string().date().optional()),
  apenasVigentesHoje: z.boolean().default(true),
  pagina: z.number().int().min(1).default(1),
  tamanhoPagina: z.number().int().min(10).max(500).default(10),
});

/** Schema de validação de `POST /api/atas/detalhes` (exige padrão PNCP `CNPJ-M-SEQ/ANO-SEQ`) */
export const detailSchema = z.object({
  numeroControlePncpAta: z.string().regex(/^\d{14}-\d-\d{6}\/\d{4}-\d+$/),
});

/** Schema de validação para consulta de abas de uma planilha (`GET /api/planilha/escrever`) */
export const spreadsheetQuerySchema = z.object({
  spreadsheetId: safeId,
  provider: providerSchema,
  driveId: safeId.optional(),
});

export const saldoAdesaoSchema = z.object({
  quantidadeHomologada: z.number().finite().nonnegative(),
  limiteOrgaoCarona: z.number().finite().nonnegative(),
  quantidadeAutorizada: z.number().finite().nonnegative(),
  saldoGlobalRestante: z.number().finite().nonnegative(),
  saldoDisponivelOrgao: z.number().finite().nonnegative(),
  indicador: z.enum(['disponivel', 'reduzido', 'esgotado', 'vencido']),
  fonte: z.enum(['oficial', 'estimativa']).optional(),
  statusValidacao: z.enum(['validado_sem_adesoes', 'validado_oficial', 'fallback_teto_legal']).optional(),
  tetoGlobal: z.number().finite().nonnegative().optional(),
  tetoIndividualOrgao: z.number().finite().nonnegative().optional(),
  totalQuantidadeAceita: z.number().finite().nonnegative().optional(),
  aceitaProprioOrgao: z.number().finite().nonnegative().optional(),
  saldoIndividualRestante: z.number().finite().nonnegative().optional(),
  totalQuantidadeSolicitadaPendente: z.number().finite().nonnegative().optional(),
  totalQuantidadeSolicitadaGeral: z.number().finite().nonnegative().optional(),
  quantidadeSolicitadaCompleta: z.boolean().optional(),
  quantidadeAceitaCompleta: z.boolean().optional(),
  situacaoCompleta: z.boolean().optional(),
  disponivelParaOrgao: z.number().finite().nonnegative().optional(),
  disponivelConsiderandoPendentes: z.number().finite().nonnegative().optional(),
  saldoGlobalInformadoPortal: z.number().finite().nonnegative().optional(),
  limiteQueRestringe: z.enum(['global', 'individual', 'portal']).optional(),
  uasgProprioOrgao: z.string().regex(/^\d{1,12}$/).optional(),
  limiteAdesaoInformado: z.number().finite().nonnegative().optional(),
  quantidadeRegistradaUnidade: z.number().finite().nonnegative().optional(),
  saldoRemanejamentoEmpenho: z.number().finite().nonnegative().optional(),
  adesoes: z.array(z.object({
    unidadeNaoParticipante: z.string().nullable().optional(),
    uasgNaoParticipante: z.string().nullable().optional(),
    situacao: z.string().optional(),
    dataAprovacaoAnalise: z.string().nullable().optional(),
    quantidadeSolicitada: z.number().finite().nonnegative().optional(),
    quantidadeSolicitadaInformada: z.boolean().optional(),
    quantidadeAceita: z.number().finite().nonnegative().optional(),
    quantidadeAceitaInformada: z.boolean().optional(),
    quantidadeAprovadaAdesao: z.number().finite().nonnegative().optional(),
  })).max(50000).optional(),
});

export const marcaResponseSchema = z.discriminatedUnion('situacao', [
  z.object({ situacao: z.literal('encontrada'), marca: z.string().trim().min(1) }),
  z.object({ situacao: z.enum(['nao_encontrada', 'ambiguo']), marca: z.null() }),
]);

export const itemParaPlanilhaSchema = z.object({
  numeroControlePncpAta: z.string().max(100),
  numeroAtaRegistroPreco: z.string().max(100),
  numeroItem: z.string().max(50),
  numeroItemAta: z.number().int().nonnegative(),
  idCompra: z.string().max(100),
  niFornecedor: z.string().max(30),
  nomeRazaoSocialFornecedor: z.string().max(500),
  descricaoItem: z.string().max(50000),
  codigoCatmat: z.string().regex(/^\d*$/),
  marcaModelo: z.string().max(1000),
  valorUnitarioEstimado: z.number().finite().nonnegative().nullable(),
  valorUnitarioAta: z.number().finite().nonnegative(),
  quantidadeAta: z.number().finite().nonnegative(),
  uasg: z.string().max(30),
  orgaoNome: z.string().max(500),
  codigoUnidadeGerenciadora: z.string().max(30),
  numeroCompra: z.string().max(100),
  numeroAta: z.string().max(100),
  dataVigenciaFinal: z.string().max(40),
  contatoFornecedor: z.object({
    cnpj: z.string().max(30), razaoSocial: z.string().max(500),
    email: z.string().max(500).optional(), telefone: z.string().max(100).optional(),
  }).optional(),
  saldoAdesao: saldoAdesaoSchema.optional(),
  quantidadeDesejadaAdesao: z.number().finite().nonnegative().optional(),
  limiteManualAdesao: z.number().finite().nonnegative().optional(),
  justificativaLimiteManual: z.string().max(1000).optional(),
  uasgReferenciaLimiteManual: z.string().regex(/^\d{0,12}$/).optional(),
}).passthrough();

/** Schema de validação para escrita em lote (`POST /api/planilha/escrever`, máx. 100 itens) */
export const spreadsheetWriteSchema = z.object({
  items: z.array(itemParaPlanilhaSchema).min(1).max(100),
  sheetType: sheetTypeSchema,
  spreadsheetId: safeId,
  sheetName: sheetNameSchema,
  provider: providerSchema,
  driveId: safeId.optional(),
  duplicateAction: z.enum(['check', 'skip', 'include']).default('check'),
}).refine(value => ({
  consumo: 'Atas - Mat. Consumo',
  permanente: 'Atas - Mat. Permanente',
  contratos: 'Atas - Contratos',
})[value.sheetType] === value.sheetName, { message: 'A aba não corresponde ao tipo de planilha.' });

/** Schema de validação para criação da planilha institucional padrão (`POST /api/sheets/create`) */
export const createSpreadsheetSchema = z.object({
  title: z.string().trim().min(1).max(120),
  provider: providerSchema,
  driveId: safeId.optional(),
});