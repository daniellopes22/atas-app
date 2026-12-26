# Arquitetura Técnica — Pesquisa de Atas de Registro de Preços (`atas-app`)

Visão geral estruturada segundo os modelos **Arc42** e **C4 Model**. Para o fluxo de adesão da versão de trabalho, consulte [Consulta de adesão e saldo](./ADESOES.md).

> Estado em 26/12/2026: versão publicada `v0.1.1`; o trabalho posterior está em pull request aguardando revisão/merge. Módulos atuais incluem base local CSV com contingência (`src/lib/csvBase.ts`), triagem CEIS/CNEP pela base mensal oficial (`src/lib/sancoesBase.ts`), cadastro no SICAF e regularidade (`src/lib/complianceApi.ts`), preço praticado e unidades participantes, buscas salvas e urgência de vigência (`src/lib/buscasSalvas.ts`, `src/lib/vigenciaUrgencia.ts`) e a fundação Tauri (`src-tauri/`, plano em [MIGRACAO-TAURI.md](./MIGRACAO-TAURI.md), fases seguintes não implementadas).

---

## 1. Introdução e Objetivos (Arc42 §1)

O `atas-app` é uma aplicação **Next.js 16 (App Router)** voltada a servidores e equipes de compras públicas brasileiras para localizar, auditar e exportar itens de **Atas de Registro de Preços (ARPs)** compatíveis com adesão ("carona") nos termos da **Lei nº 14.133/2021**.

### Objetivos de Qualidade
| Atributo | Implementação Concreta |
| :--- | :--- |
| **Apoio à análise** | Estimativas baseadas nas referências gerais de 50% por órgão e 200% no total, separadas do saldo informado pelo Portal. Dependem de confirmação e de análise de exceções. |
| **Segurança na Fronteira** | Autenticação OAuth 2.0 via NextAuth v5 (`src/auth.ts`), token extraído apenas no servidor (`src/lib/serverAuth.ts`), validação estrita Zod (`src/lib/validation.ts`) e neutralização CWE-1236 (`sanitizeSpreadsheetText`). |
| **Confiabilidade** | Limites de concorrência, paginação, timeouts e avisos para consultas incompletas; prazos variam conforme a integração. |
| **Interoperabilidade** | Planilha padrão gerada em memória (`src/lib/spreadsheet-template.ts`) com fórmulas em inglês compatíveis com Google Sheets e Excel Online. |

---

## 2. Diagrama de Contexto (C4 Level 1)

```mermaid
C4Context
  title Contexto do Sistema — Pesquisa de Atas RP
  Person(buyer, "Servidor / Pregoeiro", "Pesquisa ARPs vigentes e exporta itens para controle de adesão.")
  System(atasApp, "atas-app (Next.js)", "Plataforma web de busca, cálculo de saldo Lei 14.133/2021 e exportação.")
  System_Ext(comprasGov, "API Compras.gov.br", "Dados abertos do módulo ARP (2_consultarARPItem).")
  System_Ext(brasilApi, "BrasilAPI CNPJ", "Enriquecimento cadastral (razão social, e-mail, telefone).")
  System_Ext(pncp, "Portal PNCP / Comprasnet", "Links oficiais de Atas, Editais e Propostas.")
  System_Ext(google, "Google Workspace", "OAuth 2.0, Google Drive API v3 e Sheets API v4.")
  System_Ext(microsoft, "Microsoft 365", "Entra ID OAuth 2.0, OneDrive e Excel Online via Graph v1.0.")

  Rel(buyer, atasApp, "Usa via navegador", "HTTP local ou HTTPS hospedado")
  Rel(atasApp, comprasGov, "Consulta ARPs", "REST/JSON")
  Rel(atasApp, brasilApi, "Consulta CNPJ fornecedor", "REST/JSON")
  Rel(atasApp, pncp, "Gera links profundos", "HTTPS")
  Rel(atasApp, google, "Autentica e grava linhas", "OAuth 2.0 / REST")
  Rel(atasApp, microsoft, "Autentica e grava linhas", "OAuth 2.0 / Graph REST")
```

---

## 3. Visão de Contêineres e Fluxo de Dados (C4 Level 2)

```mermaid
flowchart LR
  subgraph Browser["Navegador (React 19 Client Components)"]
    SF["SearchForm.tsx"]
    RT["ResultsTable.tsx / AtaGroupedResults.tsx"]
    ID["ItemDetailsDrawer.tsx"]
    SP["SpreadsheetPicker.tsx"]
    EB["ExportButtons.tsx"]
  end

  subgraph Server["Next.js App Router (Node.js Runtime)"]
    AUTH["src/auth.ts\nNextAuth v5 JWT"]
    R_BUSCA["POST /api/atas/buscar"]
    R_DET["POST /api/atas/detalhes"]
    R_ADES["POST /api/atas/adesoes"]
    R_LIST["GET /api/planilha/listar"]
    R_ESC["GET/POST /api/planilha/escrever"]
    R_CREATE["POST /api/sheets/create"]
    R_HEALTH["GET /api/health"]
  end

  subgraph Domain["Camada de Domínio & Adaptadores (src/lib/)"]
    API["api.ts"]
    ADES["adesoes.ts / saldoAdesao.ts"]
    LINKS["links.ts"]
    MAP["sheetMapping.ts"]
    TPL["spreadsheet-template.ts"]
    GS["googleSheets.ts"]
    MG["microsoftGraph.ts"]
    VAL["validation.ts"]
    SAUTH["serverAuth.ts"]
  end

  SF --> R_BUSCA
  RT --> ID
  ID --> R_DET
  RT --> R_ADES
  ID --> R_ADES
  SP --> R_LIST
  EB --> R_ESC
  EB --> R_CREATE

  R_BUSCA & R_DET & R_LIST & R_ESC & R_CREATE --> SAUTH
  R_BUSCA & R_DET & R_LIST & R_ESC & R_CREATE --> VAL
  SAUTH --> AUTH

  R_BUSCA --> API
  R_DET --> API & LINKS
  R_ADES --> ADES
  R_LIST --> GS & MG
  R_ESC --> MAP --> GS & MG
  R_CREATE --> TPL --> GS & MG
```

---

## 4. Componentes e Contratos Internos (C4 Level 3)

### 4.1 Camada de Domínio (`src/lib/` & `src/types/`)

| Arquivo | Responsabilidade Principal | Símbolos-Chave |
| :--- | :--- | :--- |
| `src/types/index.ts` | Contratos de domínio, filtros e layouts de planilha | `ARPItem`, `SaldoAdesao`, `SheetRowConsumo`, `SheetRowPermanente`, `SheetRowContrato`, `SheetType` |
| `src/lib/links.ts` | Regras da Lei 14.133/2021, parsers PNCP/Comprasnet, BrasilAPI | `calcularSaldoAdesao`, `enrichWithSaldoAdesao`, `convertToPncpAtaLink`, `convertToPncpEditalLink`, `convertToPropostaItemLink`, `fetchFornecedorContato`, `safeHttpsUrl` |
| `src/lib/api.ts` | Cliente HTTP Compras.gov.br e normalização para `ARPItem` | `fetchARPItems`, `fetchARPItemsWithCache`, `fetchARPItemDetails` |
| `src/lib/adesoes.ts`, `src/lib/saldoAdesao.ts` | Consulta à unidade gerenciadora e à lista de adesões; cálculo de referências e estados de validação | `consultarAdesoes`, `calcularSaldoAdesaoItem` |
| `src/lib/sheetMapping.ts` | Mapeamento por tipo de aba e sanitização anti-injeção | `sanitizeSpreadsheetText`, `mapToConsumoRow`, `mapToPermanenteRow`, `mapToContratoRow`, `getSheetMapper` |
| `src/lib/spreadsheet-template.ts` | Workbook institucional padrão `.xlsx` com 4 abas | `buildStandardWorkbook`, `generateStandardWorkbookBuffer`, `getStandardSheetNames` |
| `src/lib/googleSheets.ts` | Adaptador Google Drive v3 e Google Sheets v4 | `listUserSpreadsheets`, `getSpreadsheetSheets`, `appendRowsToSheet` |
| `src/lib/microsoftGraph.ts` | Adaptador OneDrive/SharePoint e Excel Online Graph v1.0 | `listUserSpreadsheets`, `getSpreadsheetSheets`, `appendRowsToExcel` |
| `src/lib/excelExport.ts` | Exportação local no navegador via ExcelJS | `exportStandardWorkbook`, `exportToExcel`, `downloadExcel` |
| `src/lib/validation.ts` | Schemas Zod fail-closed para todos os endpoints | `searchSchema`, `detailSchema`, `spreadsheetQuerySchema`, `spreadsheetWriteSchema`, `createSpreadsheetSchema` |
| `src/lib/serverAuth.ts` | Extração server-side do OAuth access token via JWT | `getServerAccessToken` |

### 4.2 Contratos HTTP das API Routes (`src/app/api/`)

| Rota | Método | Auth | Validação Zod | Retorno `200 OK` |
| :--- | :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Pública | — | `{ status, service, timestamp, version }` |
| `/api/auth/[...nextauth]` | `GET`/`POST` | NextAuth | — | Fluxo OAuth / sessão JWT |
| `/api/atas/buscar` | `POST` | JWT | `searchSchema` | `{ items: ARPItem[], total: number }` |
| `/api/atas/detalhes` | `POST` | JWT | `detailSchema` | `{ item: ARPItem }` (enriquecido) |
| `/api/atas/adesoes` | `POST` | JWT ou modo local protegido | `adesoesSchema` | `{ saldo: SaldoAdesao }` |
| `/api/planilha/listar` | `GET` | JWT | `providerSchema` | `{ spreadsheets: ConnectedSpreadsheet[] }` |
| `/api/planilha/escrever` | `GET` | JWT | `spreadsheetQuerySchema` | `{ sheets: string[] }` |
| `/api/planilha/escrever` | `POST` | JWT | `spreadsheetWriteSchema` | `{ success, updatedRows?, error? }` |
| `/api/sheets/create` | `POST` | JWT | `createSpreadsheetSchema` | `{ success, provider, spreadsheetId, webViewLink, sheets }` |

---

## 5. Regras de Negócio — Lei nº 14.133/2021 (Arc42 §8)

As fórmulas abaixo representam referências gerais, não o saldo oficial ou uma autorização. Exceções e adesões anteriores devem ser verificadas com o órgão gerenciador.

1. **Referência por órgão aderente**:
   $$\text{limiteOrgaoCarona} = \lfloor \text{quantidadeHomologada} / 2 \rfloor$$
2. **Referência de teto global, quando as adesões autorizadas são conhecidas**:
   $$\text{saldoGlobalRestante} = (2 \times \text{quantidadeHomologada}) - \text{quantidadeAutorizada}$$
3. **Estimativa por aderente**: considera a referência individual, a referência global e, quando informado, o saldo do Portal. Não confirma a quantidade autorizada para o interessado.
4. **Indicador Semafórico (`SaldoAdesao.indicador`)**:
   - `'vencido'`: `dataVigenciaFinal < hoje (00:00:00)` (sobrepõe os demais estados em `enrichWithSaldoAdesao`).
   - `'esgotado'`: `saldoDisponivelOrgao <= 0`.
   - `'reduzido'`: `0 < saldoDisponivelOrgao <= limiteOrgaoCarona * 0.2`.
   - `'disponivel'`: caso contrário.

---

## 6. Decisões Arquiteturais (ADRs)

- **ADR-01 — Token OAuth restrito ao JWT server-side**: `src/auth.ts` omite `accessToken` e `refreshToken` do callback `session()`, expondo-os apenas no JWT HTTP-only lido por `getServerAccessToken()`. Evita exposição de tokens Google/Microsoft em código client-side.
- **ADR-02 — Sanitização CWE-1236 antes do `USER_ENTERED`**: `sanitizeSpreadsheetText()` prefixa `'` em strings iniciadas por `=`, `+`, `-`, `@`, `\t`, `\r`, mantendo `USER_ENTERED` seguro para números e datas sem permitir execução de fórmulas maliciosas.
- **ADR-03 — Fórmulas em inglês no template `.xlsx`**: `buildStandardWorkbook()` grava `COUNTA`, `COUNTIF`, `COUNTIFS`, `SUM` e `TODAY()` em inglês (padrão OpenXML), garantindo cálculo nativo no Google Sheets e Excel Online.
- **ADR-04 — Saldo e lista de adesões separados**: a versão local consulta a unidade gerenciadora para apresentar aceite e saldo; a lista de adesões é consultada separadamente nos detalhes. Falhas e campos ausentes não são convertidos em zeros confirmados.

---

## 7. Verificação Automatizada

- **Testes Unitários**: `npm test` executa os testes Vitest do projeto, incluindo regras de saldo, links, planilhas e rotas.
- **Build & Tipagem**: `npx tsc --noEmit` verifica tipos e `npm run build` compila a aplicação. O script do pacote Windows usa o build com webpack.
