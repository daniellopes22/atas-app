# Changelog

Todas as mudanças notáveis deste projeto serão registradas aqui, seguindo [Keep a Changelog](https://keepachangelog.com/pt-BR/1.0.0/) e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [Não lançado]

### Fase 4 — Planilha local Tauri (26/12/2026)
- Núcleo Rust: diálogos nativos de abrir/salvar planilha (plugin dialog; capabilities mínimas `dialog:allow-open`/`dialog:allow-save`, sem acesso amplo ao disco), leitura da planilha indicada (limite de 20 MB) e escrita direta no caminho escolhido com cópia de segurança (`.bak-<carimbo>`), escrita atômica (temporário na mesma pasta + renomear) e detecção de arquivo aberto no Excel (trava `~$`) ou sem permissão, com erro em linguagem de agente e seleção intacta.
- Interface: no aplicativo de mesa, botões "Salvar na minha planilha" e "Abrir planilha para atualizar" reaproveitando o mapeamento existente (abas Consumo/Permanente/Contratos, fórmulas de saldo, sem duplicar itens, atualização de coincidências); no navegador, exportar/importar cópia continua igual. Testes de roteamento/base64 com invoke simulado (129 testes).
- Não compilado neste ambiente (sem toolchain Rust): diálogo nativo e escrita real só validados em máquina Windows/Linux com o aplicativo compilado.

### Fase 3 — Comandos locais Tauri (26/12/2026)
- Núcleo Rust: `diagnostico` com presença real do índice, `buscar_local` sobre o SQLite FTS5 da fase 2 (sinônimos, filtros estruturados, paginação, mesmo formato da rota web) e `configuracao_local`; capabilities mínimas mantidas.
- Interface: busca na base local roteada para o comando local dentro do aplicativo de mesa (`lib/desktop.buscarAtas`), com erro em linguagem de agente e rota web como reserva fora dele; testes de roteamento com invoke simulado (125 testes).
- Esqueleto declarado: saldo/adesões, preço praticado, unidades, objeto e regularidade são comandos tipados que informam não estar migrados; nenhuma consulta HTTPS foi fingida no núcleo local.
- Não compilado neste ambiente (sem toolchain Rust): validação do núcleo depende do workflow de build ou de máquina com Rust/Tauri.

### Fase 2 — Índice SQLite local (26/12/2026)
- Base oficial semanal importada para SQLite FTS5 (`node:sqlite` embutido, sem dependência nativa de terceiros), arquivo único no cache do app, só itens vigentes; reimportação quando a base oficial muda, com data da base visível.
- Busca textual com ranking e sinônimos do domínio declarados na resposta (computador → microcomputador, laptop → notebook, carro → automóvel/veículo etc.), mantendo filtros estruturados e teto de coleta declarado.
- Varredura CSV mantida como reserva quando o índice falha, com a fonte usada declarada (`fonteDetalhe`); aviso de contingência inalterado.
- Medido ao vivo em 26/12/2026: importação única ~60 s (519.811 itens vigentes); "microcomputador ssd" 325 itens em 0,28 s contra 6,3 s da varredura; "computador ssd" 332 itens com sinônimo aplicado.

> Alterações implementadas e testadas localmente após a `v0.1.1`; o código correspondente e o pacote portátil atualizado ainda não foram publicados no GitHub.

### Auditoria e especificação (25/12/2026, local, não publicado)
- Migração para aplicativo de mesa Tauri 2 aprovada por Daniel (Windows 10+ portátil sem admin, Linux Mint AppImage, planilha local, login Google/Microsoft opcional, atualização pelo GitHub Releases): fundação `src-tauri`, ponte `lib/desktop`, workflow de build e plano em `docs/MIGRACAO-TAURI.md`.
- Base local CSV oficial (repositório de dados abertos, atualização semanal) com busca por especificação sem depender da API e fallback automático declarado; interface no Padrão Digital de Governo (gov.br DS); documentação de módulo em toda a biblioteca.
- Itens 1 a 6 das APIs: comparação do preço da ata com a mediana de preços praticados do mesmo CATMAT/CATSER; pressão sobre o saldo (autorizadas, pendentes e empenhado); unidades gerenciadora/participantes com quantitativo por unidade; filtro de atas vencendo em 30/60/90 dias; busca de outras atas do mesmo fornecedor; objeto da ata e documentos no PNCP a partir do resultado.
- Briefing registrado no README: alternativa à transparência do Contratos.gov.br, buscando direto nas APIs/dados abertos; especificação central é responder se o órgão permite adesão, qual o quantitativo remanescente e se há adesões autorizadas.
- Busca ampla por descrição/especificação (todos os termos na descrição, varredura de várias páginas com aviso de parcialidade); PDM como agrupamento amplo e CATMAT/CATSER apenas como refinamento opcional, pois o mesmo material pode estar em vários códigos. Novos parâmetros oficiais: tipo de item, fornecedor, modalidade e número da compra; catálogo de códigos também para serviços (CATSER).
- Correções de saldo/planilha: fórmula de saldo para adesão, limite por órgão com arredondamento consistente, `maximoAdesao` limitando o teto global, situação pendente/recusada não contada como aprovação, aceite/saldo oficiais preservados quando a lista de adesões falha, 404 sem unidade não confirma ausência, página repetida detectada, duplicidade considerando a UASG e atualização de coincidências completa.
- Segurança: limite de corpo e de requisições nas rotas, mesma origem nas escritas, allowlist opcional de login (`AUTH_ALLOWED_EMAILS`/`AUTH_ALLOWED_EMAIL_DOMAINS`), refresh token não retido, CSP de produção sem `unsafe-eval`, erros externos genéricos e diagnóstico com cache.
- Interface: filtro padrão "somente órgãos que permitem adesão", três respostas visíveis na lista/detalhes/planilha, marca e links PNCP/proposta por item, drawer não reabre sozinho, nova pesquisa volta à primeira página, acessibilidade de tabela/diálogos e páginas de erro/carregamento.
- Dependências sem uso removidas, `next-auth` beta fixado na versão exata, ExcelJS fora do carregamento inicial, CI com permissão mínima e Dependabot.

### Descrição do aplicativo (26/12/2026, local, não publicado)
- Descrição atualizada em README, `package.json`, metadados da página e docs, refletindo briefing, especificação, princípio, base CSV com contingência, CEIS/CNEP sem chave, cadastro no SICAF, busca simplificada, melhorias de experiência e fundação Tauri com fases pendentes declaradas.
- Licença conferida: arquivo `LICENSE` com o texto da GPLv3, consistente com `GPL-3.0-or-later` declarado no `package.json` e no README.

### Experiência do agente (26/12/2026, local, não publicado)
- Primeira abertura guiada em quatro passos (dispensável, lembrada localmente); estados vazios com próximos passos acionáveis, incluindo troca “computador” → “microcomputador”.
- Progresso da consulta de aceite/saldo (“X de Y” com barra); itens em consulta permanecem visíveis como “consultando…”, sem virar permissão nem saldo zero.
- `alert`/`confirm`/`prompt` substituídos por toasts e diálogos do aplicativo, com frase simples, o que continua funcionando e próximo passo.
- Barra fixa da seleção com quantidade, total estimado pelas quantidades informadas e comparação lado a lado (preço, remanescente quando consultado, validade, marca).
- Buscas salvas com nome e histórico local (reabrir com um clique, excluir); urgência visual e textual da vigência (crítico até 30 dias, atenção até 60).
- Acessibilidade: armadilha e retorno de foco nos diálogos, navegação por teclado nas linhas da tabela (Enter/Espaço e setas) e `aria-live` no progresso e nos toasts.

### Alterado
- Pesquisa prioriza itens cujo aceite de adesão foi informado pela unidade gerenciadora, com saldo do Portal consultado automaticamente e filtro opcional para mostrar os demais itens.
- A consulta inicial de aceite e saldo é independente da lista detalhada de adesões; falhas e campos ausentes não são apresentados como saldo zero.
- Interface guiada, painel lateral, seleção de planilha e mensagens de sucesso foram simplificados. A seleção permanece no navegador.
- Atualização de planilhas locais verifica alterações externas antes de salvar; arquivos `.xls` devem ser convertidos para `.xlsx`.
- Diagnóstico distingue resposta lenta de indisponibilidade confirmada.

### Limitações
- Saldo informado não é reserva nem autorização; condições da ata e disponibilidade atual devem ser confirmadas com o órgão gerenciador.
- Escrita em Google Sheets e Excel Online permanece sem validação com contas institucionais reais.
- Detalhes, fontes oficiais e resultados da verificação estão em [Consulta de adesão e saldo](docs/ADESOES.md).

## [0.1.1] - 2026-12-04

### Adicionado
- Interface de pesquisa com navegação guiada, filtros por vigência e ordenação dos resultados.
- Persistência local da seleção e da UASG do órgão no navegador.
- Consulta de saldo de adesões com limites legais, registros disponíveis no Portal e indicação explícita de estimativas quando a consulta falha.
- Triagem complementar de fornecedor por fontes públicas e atalhos para emissão/conferência de certidões.
- Importação de itens `.xlsx` e `.ods` para a cesta e atualização segura de cópias de planilhas existentes.
- Exportação local para Excel `.xlsx` e LibreOffice Calc `.ods`.
- Aplicativo portátil Windows com encerramento local protegido.
- Verificações automatizadas de qualidade e fluxo de empacotamento Windows.
- Busca por número de ata e identificador de controle PNCP.

### Alterado
- Ações de planilhas agrupadas no cabeçalho; criação de planilha usa formulário no modal.
- Pesquisa e resultados atualizados para o padrão visual Gov-Clean.
- Navegação guiada, filtros/paginação na URL e detalhes em painel sem perder a posição dos resultados.
- Exportação Excel local com estilos profissionais e salvamento direto quando suportado pelo navegador.
- Inicialização Windows sem janela de console e encerramento com confirmação na interface.
- Documentação e instruções de contribuição alinhadas às limitações presentes no código.

### Limitações conhecidas
- A escrita no Google Sheets e Excel Online ainda precisa de validação com contas e planilhas institucionais reais; conflitos de edição simultânea não são impedidos.
- Consultas de saldo e regularidade são auxiliares e não substituem a confirmação nas fontes e documentos oficiais.
- Dados externos dependem de internet; arquivos exportados localmente permanecem no computador, mas filtros e identificadores são enviados às fontes consultadas.

## [0.1.0] - 2026-11-24

### Adicionado
- Aplicação Next.js/React para pesquisar itens de Atas de Registro de Preços no módulo ARP do Compras.gov.br.
- Filtros de PDM, CATMAT/CATSER, descrição, UASG, UF, esfera, período e vigência, com paginação e link para PNCP.
- Mapeamento de itens para abas de materiais de consumo, materiais permanentes e contratos.
- Integrações opcionais de OAuth com Google Sheets/Drive e Microsoft Graph para planilhas em nuvem.
- Validação de entrada nas rotas e proteção dos tokens OAuth no servidor.
- Exportação Excel e LibreOffice, cópia tabulada e mecanismos de importação/atualização de arquivos locais.
- Testes automatizados com Vitest e documentação de configuração.
