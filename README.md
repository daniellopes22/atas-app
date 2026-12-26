# Atas app — Pesquisa de Atas de Registro de Preços para adesão

Encontra itens de Atas de Registro de Preços de outros órgãos passíveis de adesão (“carona”, Lei nº 14.133/2021), respondendo para cada item se o órgão permite adesão, qual o quantitativo remanescente e se já há adesões autorizadas — direto das APIs e repositórios de dados abertos oficiais, com base local CSV de contingência quando a API não responde, triagem do fornecedor e exportação para planilhas. Roda localmente, sem hospedagem pelo autor; a migração para aplicativo de mesa portátil (Tauri 2, Windows 10+ e Linux Mint) está aprovada, com fases 1–4 implementadas no código e compilação nas plataformas-alvo ainda pendente.

## Por que este aplicativo existe

Para aderir a uma Ata de Registro de Preços de outro órgão, o caminho usual do agente de contratação é pesquisar na transparência do [Contratos.gov.br](https://contratos.sistema.gov.br/transparencia), nas consultas de atas e itens de atas. Essa interface, porém, está constantemente fora do ar ou lenta — e, quando cai, a pesquisa para junto, mesmo os dados existindo.

Este aplicativo busca a informação **direto na fonte**, pelas APIs e repositórios de dados abertos do Compras.gov.br e do PNCP, complementados por BrasilAPI, TCU e Portal da Transparência na triagem do fornecedor. Ele não substitui o Contratos.gov.br como registro oficial, não reserva saldo e não garante autorização do órgão gerenciador: é a rota alternativa de pesquisa e triagem quando a interface oficial não responde — e, quando responde, um jeito mais rápido de organizar o trabalho.

## Princípio

**O sistema deve facilitar o trabalho do agente.** Cada tela responde direto à pergunta do agente de contratação — permite adesão? quanto resta? há adesões autorizadas? a empresa tem cadastro no SICAF? — sem exigir que ele interprete códigos, cruze portais ou adivinhe o que um campo vazio significa. O que a fonte não confirma, o sistema declara como não confirmado.

## Especificação central

Para cada item de ata, o aplicativo responde a três perguntas:

1. **O órgão gerenciador permite adesão?** Aceite confirmado pela fonte, nunca presumido; por padrão, a lista mostra somente órgãos que permitem adesão.
2. **Qual o quantitativo remanescente?** Saldo informado pelo Portal separado do teto legal teórico (50% por órgão e 200% no total, limitado pelo `maximoAdesao` da fonte quando informado).
3. **Já há adesões autorizadas?** Quantidade aceita e órgãos aderentes, com situação de cada solicitação; pendência nunca é contada como aprovação.

A pesquisa é ampla porque o CATMAT pode ser genérico demais — "computador", por exemplo — e o mesmo material pode estar espalhado em vários códigos. Por isso, o parâmetro principal é a **descrição com as especificações** procuradas (todos os termos precisam aparecer na descrição do item, varrendo várias páginas da fonte); **CATMAT/CATSER** vem em segundo lugar, como refinamento opcional; o **PDM** fica nos filtros avançados. Também são parâmetros: tipo de item (material/serviço), UASG gerenciadora, UF, esfera, vigência, CNPJ/CPF do fornecedor, modalidade e número da compra. Marca/modelo, link da ata no PNCP, link da compra/edital no PNCP e link da proposta no Comprasnet acompanham cada resultado quando a fonte os informa. Nos detalhes, o preço registrado é comparado à mediana de preços praticados do mesmo código, a pressão sobre o saldo (autorizadas, pendentes e empenhado) é explicitada, as unidades participantes e seus quantitativos são listados, o objeto da ata é exibido e há atalho para outras atas do mesmo fornecedor; a lista pode ser filtrada por atas vencendo em 30/60/90 dias.

Como o projeto existe porque a ferramenta oficial cai, ele é honesto quando a fonte falha: lentidão não é indisponibilidade, falha não é saldo zero, ausência de resposta não é ausência de adesões e resultado parcial nunca se apresenta como confirmado.


> **Estado atual (26/12/2026):** a versão publicada é a `v0.1.1`; o trabalho posterior (auditoria, especificação de adesão, base local CSV, triagem CEIS/CNEP/SICAF, tela de busca simplificada, melhorias de experiência do agente e fundação Tauri) está em pull request aguardando revisão/merge, com pendências declaradas no próprio PR (arquivos de workflow e `package-lock.json` não enviados pela integração). Este README descreve o estado do código em desenvolvimento, não só o da release. Detalhes em [Consulta de adesão e saldo](./docs/ADESOES.md) e [Migração Tauri](./docs/MIGRACAO-TAURI.md).

## Base local CSV e contingência

Além da API ao vivo, o aplicativo baixa a base oficial de itens de atas do [repositório de dados abertos do Compras.gov.br](https://repositorio.dados.gov.br/seges/comprasgov/) (atualização semanal, atas dos dois últimos anos) e pesquisa nela localmente, por descrição/especificação, CATMAT/CATSER, PDM, UASG, fornecedor, tipo, número da compra e vigência. O aceite de adesão vem da própria base; saldo e adesões autorizadas continuam conferidos na API item a item quando ela responde. Se a API falhar, a pesquisa é respondida pela base local e a tela declara a contingência com a data da última atualização da base — nunca apresenta dado antigo como se fosse ao vivo.

## Triagem do fornecedor

Para cada fornecedor, o aplicativo informa separadamente: situação cadastral (BrasilAPI/Receita), **se a empresa possui cadastro ativo no SICAF** (cadastro de fornecedores do Compras.gov.br, com habilitação para licitar), licitantes inidôneos do TCU e sanções **CEIS/CNEP**. CEIS/CNEP são consultados **sem chave**, pela base mensal oficial do Portal da Transparência baixada para a máquina do usuário; se uma chave gratuita da API do Portal for configurada (`PORTAL_TRANSPARENCIA_API_KEY`), a consulta passa a ser em tempo real, com a base mensal como reserva. Falha de download ou de consulta é declarada como indisponível — nunca como ausência de sanção. CADIN não tem consulta pública de terceiros: o aplicativo oferece o link oficial, e a consulta automática dependeria de adesão institucional do órgão ao Conecta gov.br. Os cinco atalhos de certidões (SICAF, Certidão Consolidada do TCU — que reúne inidôneos, CNIA, CEIS e CNEP —, Receita/PGFN, FGTS/CRF e CNDT trabalhista) levam aos portais oficiais com o CNPJ copiado. Triagem não substitui certidão nem a consulta atual ao SICAF.

## Experiência do agente

A tela de busca abre só com descrição/especificação e o botão de pesquisar; CATMAT/CATSER, esfera, vigência, UASG, UF, PDM e demais filtros ficam recolhidos em “Mais filtros”, com link para o catálogo oficial de códigos para quem não sabe o CATMAT/CATSER. Primeira abertura guiada em quatro passos, estados vazios com próximos passos acionáveis, progresso da consulta de aceite/saldo (“X de Y”, itens em consulta visíveis como “consultando…”), barra fixa da seleção com total estimado e comparação lado a lado, buscas salvas com nome, urgência visual e textual da vigência (crítico até 30 dias, atenção até 60) e erros em linguagem simples, sem `alert`/`confirm` do navegador. A interface segue os tokens do Padrão Digital de Governo (gov.br DS); os web components oficiais ainda não foram integrados.

## Aplicativo de mesa (Tauri) — fases 1 a 4 no código

Aprovada em 25/12/2026, a migração para aplicativo local portátil (Tauri 2) tem a fundação criada: esqueleto `src-tauri`, ponte de detecção de ambiente, workflow de build Windows/Linux e plano em [docs/MIGRACAO-TAURI.md](./docs/MIGRACAO-TAURI.md). A fase 2 (índice SQLite local da base oficial, com sinônimos e reserva CSV declarada) foi implementada no desenho atual em 26/12/2026. A fase 3 (comandos locais) foi implementada no código em 26/12/2026: busca na base local pelo núcleo Rust sobre o índice SQLite, diagnóstico e configuração local, com as consultas HTTPS (saldo/adesões, preço, unidades, objeto, regularidade) como esqueletos tipados declarados. O núcleo Rust ainda não foi compilado neste ambiente (sem toolchain Rust); a validação depende do workflow de build ou de máquina com Rust. A fase 4 (planilha local) foi implementada no código em 26/12/2026: no aplicativo de mesa, "Salvar na minha planilha" e "Abrir planilha para atualizar" usam diálogo nativo e gravam direto no caminho indicado, com cópia de segurança, escrita atômica e aviso simples se o arquivo estiver aberto ou sem permissão; no navegador continua exportar/importar cópia. Diálogo nativo e escrita real ainda não foram validados em máquina Windows/Linux com o aplicativo compilado. As fases seguintes — login Google/Microsoft opcional via OAuth PKCE e distribuição assinada com atualização pelo GitHub Releases — ainda não foram implementadas; o desenho atual continua sendo o aplicativo web local/portátil descrito abaixo.

Aplicação web local para apoiar a pesquisa de Atas de Registro de Preços no Compras.gov.br, revisar saldo legal de adesão e organizar resultados em planilhas. A ferramenta é destinada a equipes administrativas e não substitui análise do processo, documentos oficiais ou orientação jurídica.

> **Atenção:** confirme saldo, vigência, fornecedor e certidões nas fontes oficiais antes de instruir uma contratação. As integrações de escrita em Google Sheets e Excel Online ainda precisam de validação com contas institucionais e podem sofrer conflitos de edição simultânea. Não use a versão atual como registro oficial único.

## Abrir no Windows sem comandos

Se recebeu o pacote portátil `Pesquisa-de-Atas-Windows.zip`, extraia todos os arquivos, abra a pasta **Pesquisa de Atas** e dê dois cliques em **Abrir Pesquisa de Atas.exe**. O iniciador inicia o servidor em segundo plano, abre o navegador e fecha automaticamente; nenhuma janela de console ou do iniciador fica aberta durante o uso. Para encerrar, clique em **Encerrar Sistema** no cabeçalho do navegador e confirme. A tela de despedida informa quando é seguro fechar a aba. A pesquisa e a exportação local funcionam sem conta, mas precisam de internet para consultar as fontes públicas.

A versão portátil permite encerrar o serviço pelo cabeçalho, mediante confirmação. Esse comando só funciona no aplicativo local iniciado com a proteção apropriada; não fica disponível para encerrar hospedagens remotas.

A versão portátil é distribuída separadamente do código-fonte e não exige instalar Node.js. Ela usa apenas o próprio computador na porta 3000 e não contém credenciais. Os botões de conexão ficam desativados enquanto um administrador não cadastrar os aplicativos Google e Microsoft e configurar credenciais válidas no ambiente do servidor; não distribua segredos em pacotes compartilhados. A configuração presente, por si só, não garante que o provedor a aceitará.

O status do sistema faz uma verificação rápida das fontes externas. Se uma fonte não responder a tempo, o status fica **não confirmado**, não indisponível: ainda é possível tentar a pesquisa. O aplicativo portátil pode continuar aguardando a resposta da pesquisa, que também pode ser cancelada.

A pesquisa permite escolher 10, 20, 50, 100 ou 500 itens por página; o padrão é 100 para reduzir a chance de uma página vazia após os filtros. Quantidades maiores podem demorar mais. No aplicativo portátil, a pesquisa aguarda a resposta do Portal e pode ser cancelada; na hospedagem web, o tempo é limitado. Descrição/especificação varre várias páginas da fonte (a API não filtra por texto) e avisa quando a varredura é parcial; validade final, UF e esfera são aplicados aos itens encontrados. A ordenação também se limita à página carregada. A esfera vem do cadastro atual de órgãos vinculado à UASG, não necessariamente da situação histórica da ata. Se não for possível confirmá-la, o item é omitido e um aviso é exibido. O filtro de UF usa o cadastro atual de UASGs ativas, conservado em memória por até 24 horas; unidades sem código ou não ativas são excluídas.

As consultas ao cadastro de UASGs são limitadas a duas simultâneas e repetidas em caso de indisponibilidade temporária. Se o cadastro vier incompleto ou não puder ser consultado, o filtro informa a falha em vez de apresentar uma lista incompleta como definitiva.

Para consultar sugestões de CATMAT/CATSER, digite uma descrição e clique em **Encontrar códigos para esta descrição**. São exibidos no máximo os primeiros 20 códigos; selecionar um código apenas refina a pesquisa, sem descartar a descrição digitada, 

O aplicativo consulta a data no Portal de Compras, no horário de Brasília, e a exibe no formulário; ela não é calculada a partir do relógio do computador. Se não conseguir confirmá-la, a pesquisa fica indisponível até uma nova tentativa. Uma data do computador muito incorreta pode impedir a verificação de certificados HTTPS e, nesse caso, precisará ser corrigida para restabelecer a conexão segura. Por padrão, a validade final procurada vai de um mês de calendário após a data consultada até um ano depois dessa data. Por exemplo, em 02/12/2026, o intervalo será 02/01/2027 a 02/01/2028. Em **Mais filtros**, ajuste o intervalo de início da vigência exigido pelo Portal; o padrão cobre os últimos 12 meses e pode excluir atas mais antigas ainda vigentes. Nos resultados, o filtro “vence em até” mostra atas vencendo em 30/60/90 dias.

Use o menu para ir à pesquisa, à seleção para planilha ou ao status. Ao abrir os detalhes, as abas separam o resumo, a descrição e marca, a regularidade do fornecedor e as adesões e empenhos; feche o painel para voltar à pesquisa. Na seção **Minhas Planilhas**, escolha a aba e clique em **Enviar para Planilha**. Entre na conta, escolha ou crie o arquivo e confirme o envio; caso existam possíveis duplicatas, escolha como tratá-las. A confirmação de sucesso oferece um link direto quando o provedor disponibiliza um endereço válido. Se o link Microsoft não estiver disponível, abra o arquivo pelo OneDrive ou SharePoint. A seleção de itens permanece neste navegador ao limpar a busca.

Após a busca, o aplicativo consulta automaticamente o aceite de adesão e o saldo informados pelo Portal para a unidade gerenciadora, usando a ata, o item e a UASG dessa unidade. Não é necessário informar a UASG de quem pesquisa. Por padrão, são mostrados somente itens com aceite confirmado, inclusive quando o saldo é zero ou não foi informado. Desative **Somente órgãos que permitem adesão** para examinar os demais, inclusive os não confirmados, e abra **Adesões/Empenhos** para tentar novamente. O filtro se aplica apenas à página recebida; consulte também as próximas páginas.

São feitas no máximo duas requisições simultâneas ao Portal, que pode demorar; o progresso e os itens não confirmados são indicados na página. A lista detalhada de adesões é consultada separadamente ao abrir **Adesões/Empenhos**, sem atrasar o saldo na pesquisa. Quando completa, apresenta a soma das quantidades aprovadas de todos os órgãos. A estimativa por aderente é apenas uma referência; não desconta adesões anteriores de um mesmo órgão. A ausência de informações não é tratada como zero, e HTTP 404 não comprova que não houve adesões. Consultas confirmadas ficam em cache por até duas horas; **Atualizar saldo agora** consulta novamente sem usar o cache.

O saldo do Portal é compartilhado e não reserva quantidade nem garante autorização. Confirme a disponibilidade atual, a vigência, o aceite do gerenciador e fornecedor e as condições da ata. Os limites são uma referência geral, sujeitos a exceções: consulte o [art. 86 da Lei nº 14.133/2021](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14133.htm) e o [art. 32 do Decreto nº 11.462/2023](https://github.com/ctresb/leis/blob/main/federal/decretos/2023/dec-11462-2023-03-31.md). Nas exportações, o saldo informado pelo Portal aparece separado da estimativa por aderente.

Nos detalhes, é possível consultar os empenhos do item separados por unidade e tipo. Esses registros não são somados, pois a fonte pode apresentar categorias diferentes. A consulta de adesões tem limite de segurança de 100 páginas, e a de empenhos, três páginas, ambas com até 500 registros por página. Uma lista incompleta gera aviso e não é apresentada como confirmada.

No painel de regularidade, **Consultar dados do fornecedor** verifica separadamente cada fonte descrita em “Triagem do fornecedor” acima. Cada serviço tem fila própria; consultas bem-sucedidas ficam em cache por até seis horas e **Consultar novamente** força nova consulta. Falha em uma fonte não significa ausência de registro, e não encontrar registro não comprova regularidade.

A seleção continua disponível entre páginas e ao reabrir o navegador; o saldo salvo na seleção é descartado ao reabrir para não apresentar dados antigos como atuais. Pesquise novamente o item para consultar o saldo. Nos detalhes de um item selecionado, um limite baseado em extrato pode ser anotado com justificativa para comparação; ele não altera o saldo consultado nem as fórmulas exportadas e deve ser registrado no processo. As exportações incluem o status SICAF informado na ata, que não substitui verificação atual.

Em **Minha Planilha**, informe a quantidade que seu órgão pretende solicitar e confira o total estimado antes de exportar. Essa quantidade é identificada como planejamento e não é tratada como saldo confirmado. **Criar nova planilha Excel** gera o modelo institucional com os itens selecionados na aba escolhida, fórmulas, cabeçalhos, filtros, bordas, cores alternadas e formatos monetários. Em navegadores compatíveis, escolha onde salvar pelo seletor do sistema; nos demais, o arquivo é baixado.

Para trabalhar em um arquivo existente, escolha **Abrir planilha do computador** e selecione a aba de destino. Em Chrome e Edge, o navegador pode salvar as alterações diretamente no arquivo aberto; em outros navegadores, o original é preservado e uma cópia atualizada é baixada. Se o tamanho ou a data de modificação do arquivo mudar após a abertura, reabra-o antes de salvar; essa verificação não substitui o cuidado de evitar edição simultânea. A atualização aceita `.xlsx` e `.ods` de até 20 MB; arquivos antigos `.xls` devem primeiro ser salvos como `.xlsx` no Excel ou LibreOffice. **Importar itens para a seleção** lê as linhas identificáveis da aba escolhida, sem repetir itens já selecionados; fórmulas não são usadas como identificadores e linhas incompletas são listadas. Para gravar a cesta, selecione **Acrescentar sem repetir** ou **Atualizar coincidências identificadas**. A substituição exige uma única correspondência de ata, item, UASG e fornecedor; coincidências incompletas ou ambíguas não são alteradas e aparecem na lista para conferência. Linhas sem número de ata e de item bloqueiam a inclusão até que sejam conferidas manualmente e a caixa correspondente seja marcada. A confirmação vale apenas para o arquivo e a seleção atuais. Os arquivos são processados localmente pelo navegador, sem envio ao servidor.

O aplicativo preserva as demais abas e evita alterar células agrupadas, fórmulas e dados manuais que não consegue atualizar com segurança. As colunas de saldo são acrescentadas após as áreas já ocupadas, quando necessário. Planilhas protegidas, assinadas, com macros no Excel ou com estruturas não reconhecidas podem ser recusadas; não há garantia de suporte a todos os recursos de arquivos elaborados por outros programas. A importação preenche apenas os dados encontrados na planilha: saldo legal, situação atual, códigos PNCP indisponíveis e demais informações não são inventados nem confirmados. Confira os itens importados e a cópia gerada no Excel ou LibreOffice antes de usá-los e mantenha o arquivo original como segurança.

As marcas também são consultadas automaticamente na pesquisa de preços do Compras.gov.br, em até três consultas simultâneas. A marca só é associada quando compra, item, CATMAT e fornecedor coincidem; resultados incompletos ou marcas conflitantes não são atribuídos. A fonte informa a marca da compra, não uma confirmação independente do conteúdo da ata: confira o documento antes de usar o dado. Abra os detalhes do item para tentar novamente quando a marca não estiver confirmada.

Após pesquisar, você pode filtrar a página por marca, órgão, validade e saldo informado pelo Portal, além de ordenar os resultados. O filtro de saldo mostra valores positivos informados pelo Portal, exceto itens que não aceitam adesões, sem garantir autorização. O filtro por marca considera apenas marcas já encontradas na página; itens sem marca confirmada não aparecerão numa busca por marca, inclusive enquanto a consulta estiver em andamento. A seleção continua ativa ao trocar de visualização, aplicar filtros, fazer outra pesquisa ou mudar de página; um aviso mostra quando há itens selecionados ocultos.

[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-000000?logo=next.js)](https://nextjs.org/) [![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/) [![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3.3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/) [![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?logo=vercel)](https://vercel.com/) [![Lei 14.133/2021](https://img.shields.io/badge/Compras_públicas-Lei_14.133%2F2021-1D4ED8)](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14133.htm) [![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)

Aplicação web para pesquisar Atas de Registro de Preços na API de Dados Abertos do Compras.gov.br, calcular saldo de adesão, reconstruir links do PNCP e Comprasnet e enviar resultados para Google Sheets ou Excel Online.

> Sistema voltado ao apoio operacional de equipes administrativas. O cálculo de saldo usa os limites configurados no código e não substitui análise jurídica, documental ou conferência de adesões já autorizadas.

## Principais recursos

- Busca por descrição/especificação primeiro; CATMAT/CATSER como refinamento, PDM nos filtros avançados, além de esfera, UF, UASG, fornecedor, modalidade, número da compra e vigência.
- Base local CSV oficial com contingência declarada e data da última atualização quando a API não responde.
- Três respostas por item: permite adesão, quantitativo remanescente e adesões autorizadas, com progresso da consulta item a item.
- Triagem do fornecedor: cadastro no SICAF, TCU, CEIS/CNEP sem chave pela base mensal oficial e atalhos de certidões.
- Buscas salvas, barra fixa da seleção com comparação lado a lado e urgência de vigência.
- Filtro de atas vigentes na data atual e de atas vencendo em 30/60/90 dias.
- Cálculo automático do limite de 50% por órgão e do teto global de 2 vezes a quantidade homologada.
- Enriquecimento de contato do fornecedor pela BrasilAPI CNPJ.
- Reconstrução de links da Ata e do Edital no PNCP e do item no Comprasnet.
- Barra comparativa de menor preço e preço médio quando disponível na interface.
- Seleção de itens e inclusão em planilhas Google ou Excel Online.
- Exportação offline para `.xlsx` e `.ods`, com colunas separadas para quantidade solicitada, aceita e saldo legal disponível; dados ausentes são rotulados e não se tornam zero confirmado.
- Atualização de uma cópia de planilhas `.xlsx` e `.ods` compatíveis, com conferência de coincidências e preservação do arquivo original.
- Abas de destino: `Atas - Mat. Consumo`, `Atas - Mat. Permanente` e `Atas - Contratos`.

> O CATMAT usa o campo `codigoItem` da resposta de atas. A marca é pesquisada separadamente na compra correspondente e pode ficar em branco; modelo e valor estimado não são fornecidos com segurança e não são inventados. Adesões são consultadas automaticamente; falhas e respostas incompletas não são tratadas como saldo zero.

## Guia rápido para usuários

1. Abra o aplicativo portátil para pesquisar sem login. No menu **Planilhas**, baixe o modelo vazio ou, após a configuração administrativa, conecte uma planilha na nuvem.
2. Para gravar na nuvem, entre com sua conta Google ou Microsoft e escolha uma planilha disponível.
3. Pesquise pela descrição e especificações do que você precisa. CATMAT/CATSER, período e demais filtros ficam em “Mais filtros”.
4. Marque itens, escolha uma aba de destino e use **Incluir na planilha** ou o menu **Baixar arquivo** para Excel (`.xlsx`) ou LibreOffice Calc (`.ods`). Em **Atualizar planilha existente**, importe linhas identificadas para a cesta ou baixe uma cópia atualizada de um arquivo local.

## Instalação para desenvolvedores e equipes de TI

Requer Windows, macOS ou Linux com Node.js `^20.19.0` ou `>=22.12.0`.

```bash
git clone <endereço-do-repositório>
cd atas-app
npm ci
cp .env.example .env.local
npm run dev
```

No PowerShell do Windows, use `Copy-Item .env.example .env.local`. A pesquisa e as exportações locais não exigem credenciais OAuth. Para habilitar planilhas na nuvem, configure os IDs e segredos Google/Microsoft no `.env.local` do servidor, seguindo as instruções abaixo; não coloque segredos no navegador, no repositório, em issues ou no pacote portátil. Os endereços de retorno locais são `http://localhost:3000/api/auth/callback/google` e `http://localhost:3000/api/auth/callback/azure-ad`.

Verifique uma alteração antes de distribuí-la:

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

Para gerar o pacote portátil no Windows, com Node.js instalado apenas na máquina de desenvolvimento, execute `.\scripts\gerar-portatil.ps1`. O script prepara um diretório isolado, inclui o runtime necessário, verifica o iniciador e não sobrescreve um arquivo ZIP preexistente. Para preservar o pacote que já existe em `dist`, informe outro caminho: `.\scripts\gerar-portatil.ps1 -OutputPath "$env:TEMP\Pesquisa-de-Atas-Windows.zip"`. O usuário final não precisa instalar Node.js.

O iniciador Windows é compilado sem console usando `/target:winexe` no script acima. Para recompilar somente o `.exe` manualmente no PowerShell, a partir da raiz do repositório, use:

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /out:".\Abrir Pesquisa de Atas.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll .\desktop\Iniciar.cs
```

O processo Node iniciado pelo `.exe` também usa `CreateNoWindow = true` e `WindowStyle.Hidden`; no fluxo normal, o navegador é a única janela visível. O botão **Encerrar Sistema** envia a confirmação ao servidor local e mostra uma tela de despedida antes do encerramento do processo.

## Fontes de dados e arquitetura

| Integração | Informação fornecida |
|---|---|
| [Compras.gov.br Dados Abertos — módulo ARP](https://dadosabertos.compras.gov.br/) | Itens, atas, quantidades, valores, fornecedor, órgão e vigência. Cliente usa `modulo-arp/2_consultarARPItem`. |
| [Compras.gov.br Dados Abertos — pesquisa de preços](https://dadosabertos.compras.gov.br/swagger-ui/index.html) | Marca informada na compra correspondente, usando `modulo-pesquisa-preco/1_consultarMaterial`. A [ferramenta de referência](https://suportedadoslivres.streamlit.app/) também utiliza essa fonte para preços de compras realizadas; esses preços não são automaticamente preços de atas. |
| [PNCP](https://pncp.gov.br/) | Links informados pela fonte, quando disponíveis, ou reconstruídos a partir de `numeroControlePncpAta`. |
| [Comprasnet](https://cnetmobile.estaleiro.serpro.gov.br/) | Link reconstruído para acompanhamento da proposta do item. |
| [BrasilAPI CNPJ](https://brasilapi.com.br/) e cadastro de fornecedores do Compras.gov.br | Razão social, e-mail e telefone; o cadastro oficial também pode fornecer porte e natureza jurídica. |
| [Google Sheets/Drive](https://developers.google.com/sheets/api) | Lista de planilhas Google, leitura de abas e inclusão de linhas. |
| [Microsoft Graph](https://learn.microsoft.com/graph/) | Lista de arquivos Excel no OneDrive, leitura de worksheets e escrita no workbook. |

### Estrutura principal

```text
src/
├── auth.ts                         # NextAuth: Google e Azure AD
├── app/
│   ├── (auth)/login/page.tsx       # Login
│   ├── (dashboard)/buscar/page.tsx # Busca, seleção e escrita
│   └── api/                        # Rotas HTTP da aplicação
├── components/                     # Formulário, tabela, exportação e seletor
├── lib/
│   ├── api.ts                      # Cliente Compras.gov.br
│   ├── links.ts                    # PNCP, Comprasnet, BrasilAPI e saldo legado
│   ├── saldoAdesao.ts              # Cálculo puro e normalização das adesões
│   ├── googleSheets.ts              # Google Sheets/Drive
│   ├── microsoftGraph.ts            # Excel Online/OneDrive
│   ├── sheetMapping.ts              # Mapeamento das três abas
│   ├── excelExport.ts               # Exportação local XLSX
│   └── odsExport.ts                 # Exportação local ODS
└── types/index.ts                  # Tipos compartilhados
```

### Privacidade, segurança e limites conhecidos

- NextAuth mantém sessão no servidor e entrega tokens somente às rotas autenticadas.
- Credenciais ficam em variáveis de ambiente e `.env*` está ignorado pelo Git.
- Rotas validam autenticação, provedor, identificador da planilha e itens antes da escrita.
- A aplicação usa URLs externas fixas para integrações conhecidas.
- O processamento da cesta e os arquivos exportados localmente permanecem no navegador/computador. Para pesquisar, os filtros e requisições necessárias são enviados aos serviços públicos do Compras.gov.br e, quando aplicável, BrasilAPI/TCU/Portal da Transparência. Se o usuário optar por conexão em nuvem, os dados selecionados são enviados ao Google Sheets ou Microsoft Graph. Portanto, a ferramenta **não funciona 100% offline nem mantém todo o tráfego exclusivamente no computador**.
- O aplicativo portátil vincula o servidor a `127.0.0.1`; o encerramento local é limitado ao modo desktop. Não exponha a porta local à rede.
- Fórmulas e conteúdo de planilhas exigem revisão antes de uso institucional; não trate entrada externa como fórmula confiável.
- A verificação de duplicidade é preventiva, não atômica; não impede conflitos entre usuários simultâneos.
- O seletor Google usa `drive.file` e pode listar somente arquivos já autorizados para o aplicativo; não implementa Google Picker. O seletor Microsoft mostra somente arquivos `.xlsx` entre os 100 itens mais recentes na raiz do OneDrive, não navega por pastas ou sites SharePoint. A API Excel exige formato Open XML; `.xls` não é suportado. Consulte as restrições de conta na [documentação Microsoft](https://learn.microsoft.com/en-us/graph/api/resources/excel?view=graph-rest-1.0).

## Implantação para administrador

### Etapa A — Google Cloud Console

1. Abra o [Google Cloud Console](https://console.cloud.google.com/) e crie ou selecione um projeto.
2. Ative **Google Sheets API**, **Google Drive API** e **Google Picker API**. A implementação atual usa diretamente Sheets e Drive; Picker deve ser ativado apenas se versão futura do seletor precisar dele.
3. Configure **APIs e serviços → Tela de consentimento OAuth**. Adicione os escopos usados pelo código:
   - `https://www.googleapis.com/auth/spreadsheets`
   - `https://www.googleapis.com/auth/drive.file`
   - `openid email profile`
4. Em **Credenciais**, crie um **ID do cliente OAuth → Aplicativo da Web**.
5. Adicione estes URIs de redirecionamento autorizados:
   - `https://<seu-dominio>.vercel.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google`
6. Copie Client ID e Client Secret para `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.
7. Crie uma chave de API se a versão implantada usar Google Picker. O código atual não lê variável `GOOGLE_API_KEY`.

### Etapa B — Microsoft Entra ID / Azure Portal

1. Abra [Microsoft Entra](https://entra.microsoft.com/) → **Registros de aplicativo** → **Novo registro**.
2. Cadastre plataforma **Web** com:
   - `https://<seu-dominio>.vercel.app/api/auth/callback/azure-ad`
   - `http://localhost:3000/api/auth/callback/azure-ad`
3. Em **Permissões de API → Microsoft Graph → Delegadas**, adicione `Files.ReadWrite` e `User.Read`. O código também solicita `openid email profile offline_access`.
4. Em **Certificados e segredos**, crie um **Client Secret** e copie o valor imediatamente.
5. Copie IDs e segredo para `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET` e `AZURE_AD_TENANT_ID`. Use `common` para o tenant padrão aceito pelo código.

### Etapa C — Vercel

1. Publique o repositório no GitHub.
2. Abra [Vercel](https://vercel.com/new), importe o repositório e mantenha framework **Next.js**.
3. Cadastre variáveis em **Settings → Environment Variables**:

| Variável | Obrigatória | Onde obter |
|---|---:|---|
| `NEXTAUTH_URL` | Sim | URL final do deploy, ex: `https://seu-app.vercel.app` (usado pelo NextAuth para callbacks). |
| `AUTH_SECRET` ou `NEXTAUTH_SECRET` | Sim em hospedagem; opcional local | Gere com `openssl rand -base64 32`. Use um segredo estável no serviço hospedado e nunca o publique. |
| `GOOGLE_CLIENT_ID` | Sim para Google | Google Cloud Console → credencial OAuth. |
| `GOOGLE_CLIENT_SECRET` | Sim para Google | Google Cloud Console → credencial OAuth. |
| `AZURE_AD_CLIENT_ID` | Sim para Microsoft | Entra → ID do aplicativo (cliente). |
| `AZURE_AD_CLIENT_SECRET` | Sim para Microsoft | Entra → valor de Client Secret. |
| `AZURE_AD_TENANT_ID` | Não | ID do tenant; `common` é padrão no código. |
| `PORTAL_TRANSPARENCIA_API_KEY` | Não | Chave opcional gratuita da API do Portal da Transparência para CEIS/CNEP em tempo real. Sem ela, a consulta usa a base mensal oficial baixada localmente. |

### Callback URLs obrigatórias

| Provedor | URL de Callback |
|---|---|
| Google | `https://<seu-dominio>.vercel.app/api/auth/callback/google` |
| Microsoft (Azure AD) | `https://<seu-dominio>.vercel.app/api/auth/callback/azure-ad` |

> Configure **exatamente** estas URLs nos respectivos consoles OAuth. Substitua `<seu-dominio>` pelo domínio Vercel real após o primeiro deploy.

4. Faça o deploy.
5. Substitua `<seu-dominio>` pelo domínio Vercel real nos dois provedores OAuth.
6. Redeploy após alterar variáveis ou callbacks.

> A autenticação usa `NEXTAUTH_SECRET` ou `AUTH_SECRET`, além das credenciais dos provedores configurados. No aplicativo local, uma chave aleatória temporária pode ser criada para a execução; sessões são perdidas ao reiniciar. Em hospedagem, configure uma chave estável. `PORTAL_TRANSPARENCIA_API_KEY` é opcional e deve permanecer somente no servidor.

### Alternativa — Render

1. Publique o código no GitHub e crie um **Web Service** no [Render](https://render.com/), selecionando o repositório.
2. Escolha Node.js, use `npm ci && npm run build` para compilação e `npm start` para inicialização. Selecione o plano gratuito quando disponível.
3. Configure `HOST=0.0.0.0`, `NEXTAUTH_URL` com a URL HTTPS do serviço e um `AUTH_SECRET` ou `NEXTAUTH_SECRET` persistente. O Render fornece `PORT`; configure também as credenciais dos provedores desejados conforme as etapas anteriores.
4. Cadastre nos provedores OAuth os mesmos caminhos de callback acima, substituindo o domínio pelo endereço do Render, e faça o deploy. O serviço gratuito pode hibernar e demorar a responder ao primeiro acesso.

## Modelo das planilhas

A planilha conectada deve possuir a aba escolhida com o nome exato. O sistema valida a existência da aba antes de escrever no Google Sheets. Para Excel Online, mantenha worksheets com esses nomes:

- `Atas - Mat. Consumo`
- `Atas - Mat. Permanente`
- `Atas - Contratos`

A planilha anexada ao projeto pode servir como modelo operacional. Faça cópia antes de testar escrita automática.

## Execução local

Requisito: Node.js compatível com Next.js 16 e npm.

```bash
npm ci
cp .env.example .env.local
npm run dev
npm test
npm run build
```

> Scripts disponíveis: `dev`, `build`, `start`, `lint` e `test` (executa `vitest run`).

Abra `http://localhost:3000`.

No Windows PowerShell, copie o ambiente com:

```powershell
Copy-Item .env.example .env.local
```

> Nunca envie `.env.local`, segredos OAuth, tokens ou planilhas locais `*.xlsx`, `*.xls` e `*.xlsm` ao repositório. O `.gitignore` já protege `.env*`; confirme a proteção de planilhas antes do primeiro commit.

## Scripts disponíveis

| Comando | Uso |
|---|---|
| `npm run dev` | Desenvolvimento local |
| `npm run build` | Build de produção |
| `npm run start` | Executar build de produção |
| `npm run lint` | Verificar lint |
| `npm run release:patch`, `release:minor`, `release:major` | Atualizar versão e lockfile sem criar commit ou tag |

O `npm run start` usa `server.js`: no endereço local padrão, gera uma chave temporária se nenhuma estiver configurada; sessões são perdidas ao reiniciar. Para disponibilização em rede, defina `HOST`, `PORT` e uma chave persistente `NEXTAUTH_SECRET` ou `AUTH_SECRET`; não habilite o modo local. Na Vercel, configure uma chave persistente no ambiente da plataforma. O pacote portátil usa o servidor standalone gerado pelo Next.js e gera uma chave por execução no próprio iniciador.

O CI verifica lint, tipos, testes e build. A automação de release cria um pacote Windows ao receber uma tag `vX.Y.Z` igual à versão do `package.json`; os comandos de versão não criam nem publicam tags. Para preparar uma versão, execute `npm run release:patch`, `npm run release:minor` ou `npm run release:major`, atualize a seção correspondente do `CHANGELOG.md` e revise as alterações. Em seguida, crie e publique a tag correspondente, por exemplo no PowerShell:

```powershell
$version = node -p "require('./package.json').version"
git add package.json package-lock.json CHANGELOG.md
git commit -m "chore: release v$version"
git tag -a "v$version" -m "Release v$version"
git push origin main --follow-tags
```

A publicação exige permissão `contents: write` no repositório. A versão atual do `package.json` deve ser alinhada à tag que será publicada.

Os testes de atualização de planilhas que dependem do navegador são executados separadamente de `npm test`. Inicie `npx --no-install vite --config vitest.config.mts --host 127.0.0.1`, abra `/tests/existing-xlsx.browser.html` e `/tests/existing-ods.browser.html` no endereço informado e confirme **PASSOU** em cada página. Encerre o servidor ao terminar.

## Licença e contribuição

Copyright © 2026 **Daniel Lopes Ferreira**.

Este projeto é software livre licenciado sob a **GNU General Public License, versão 3 ou posterior (GPL-3.0-or-later)**, conforme declarado no `package.json` — padrão adotado pelo **Software Público Brasileiro** (Portaria STI/MP nº 46/2016 e Lei nº 9.609/1998). Você pode usar, estudar, modificar e redistribuir este código, desde que eventuais obras derivadas permaneçam sob a mesma licença livre. Consulte o texto integral em [`LICENSE`](./LICENSE).

Contribuições são bem-vindas via Pull Request seguindo [`CONTRIBUTING.md`](./CONTRIBUTING.md) e o checklist de [`.github/PULL_REQUEST_TEMPLATE.md`](./.github/PULL_REQUEST_TEMPLATE.md). Para vulnerabilidades de segurança, consulte [`SECURITY.md`](./SECURITY.md).

## Solução de problemas

- **Login falha:** confira variáveis, callbacks exatos e relógio do ambiente.
- **Planilha não aparece:** confirme provedor, permissões delegadas e arquivo no Drive/OneDrive correto.
- **Aba não encontrada:** use um dos três nomes exatos.
- **Saldo inesperado:** confira a consulta de adesões e confirme os dados com o órgão gerenciador; a informação pode estar incompleta ou desatualizada.
- **`npm test` falha:** verifique se as dependências estão instaladas (`npm ci`) e rode `npx vitest run` para diagnóstico.

## Rotas internas

| Método | Rota | Função |
|---|---|---|
| `GET`, `POST` | `/api/auth/[...nextauth]` | OAuth e sessão |
| `POST` | `/api/atas/buscar` | Pesquisa ARP |
| `POST` | `/api/atas/detalhes` | Detalhes e enriquecimento |
| `GET` | `/api/planilha/listar` | Lista planilhas do provedor |
| `POST` | `/api/planilha/escrever` | Escreve itens na planilha |
| `POST` | `/api/sheets/create` | Cria planilha padrão institucional (Google/Microsoft) |

## Recursos e limites

- Os resultados podem ser visualizados em lista ou agrupados por ata, selecionados e exportados para Excel ou copiados para colagem.
- A consulta de contato é feita sob demanda na BrasilAPI. Os links disponíveis são reconstruídos a partir dos dados retornados.
- A planilha padrão contém as três abas de dados, com cabeçalhos na linha 2, e um painel de resumo. O layout das abas segue as colunas auditadas da planilha original.
- Antes da escrita, a aplicação compara número da ata e item e permite ignorar possíveis duplicados. Atas de órgãos diferentes podem ter o mesmo número; confirme o alerta. Essa consulta não é uma operação atômica: edições simultâneas por outras pessoas podem causar duplicações ou sobrescrever dados, especialmente no Excel.
- A escrita simultânea e as integrações com contas reais ainda precisam ser validadas. Não use a escrita em nuvem para dados importantes.
