# Changelog

Todas as mudanças notáveis deste projeto serão registradas aqui, seguindo [Keep a Changelog](https://keepachangelog.com/pt-BR/1.0.0/) e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [Não lançado]

> Alterações implementadas e testadas localmente após a `v0.1.1`; o código correspondente e o pacote portátil atualizado ainda não foram publicados no GitHub.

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
