# Consulta de adesão e saldo

> **Publicação:** este documento registra o comportamento da versão de trabalho testada localmente em 4 de dezembro de 2026. As alterações de código posteriores à `v0.1.1` e o pacote Windows atualizado **ainda não foram publicados no GitHub**. A versão publicada pode se comportar de modo diferente.

## Objetivo e uso

O aplicativo ajuda a identificar itens de atas de **outras unidades gerenciadoras** que o Portal informa aceitar adesão e mostra o saldo de adesões informado para a ata e o item. Não é necessário informar a UASG de quem pesquisa.

1. Pesquise o material ou use os filtros disponíveis. A pesquisa depende de conexão com as fontes públicas.
2. Aguarde a consulta automática de aceite e saldo. O Portal pode demorar; os resultados aparecem conforme as respostas chegam.
3. Por padrão, **Somente itens que aceitam adesão** exibe os itens com aceite confirmado, inclusive quando o saldo é zero ou não foi informado. Para exigir saldo maior que zero, ative também **Apenas com saldo informado maior que zero**.
4. Para ver itens que não aceitam ou cujo aceite não foi confirmado, desative o filtro de aceite. O aplicativo informa quantos itens não puderam ter o aceite confirmado.
5. Abra os detalhes e a aba **Adesões/Empenhos** para consultar a lista de adesões e, se necessário, atualizar a informação. Essa lista é consultada separadamente e não precisa terminar para mostrar o saldo na pesquisa.
6. Os filtros locais e a ordenação abrangem apenas a página recebida. Verifique as próximas páginas, mesmo quando a atual estiver vazia.

**Saldo zero** é um valor informado igual a zero. **Não informado** ou **não confirmado** não significa zero. Um aceite confirmado com saldo zero não deve ser interpretado como disponibilidade para pedir quantidade positiva.

O saldo exibido é compartilhado, não constitui reserva nem garante autorização. Antes de instruir a contratação, confirme saldo atual, vigência, condições e aceite com o órgão gerenciador e o fornecedor. A estimativa por aderente é uma referência, sujeita a exceções, e não confirma adesões anteriores do mesmo órgão.

## Fontes e interpretação

| Fonte | Uso na versão de trabalho |
|---|---|
| [API de Dados Abertos — OpenAPI](https://dadosabertos.compras.gov.br/v3/api-docs) | `modulo-arp/2_consultarARPItem` pesquisa itens. |
| Mesma API, `modulo-arp/3_consultarUnidadesItem` | Consulta por número da ata, UASG gerenciadora e número do item. A linha da unidade `GERENCIADORA` fornece `aceitaAdesao` e, quando informado, `saldoAdesoes`. Saldos repetidos em unidades participantes não são somados. |
| Mesma API, `modulo-arp/5_consultarAdesoesItem` | Lista adesões da ata e item para todos os órgãos. Somente uma lista completa permite apresentar a soma de quantidades aprovadas como confirmada. Falha, resposta incompleta ou HTTP 404 não comprovam ausência de adesões. |
| Mesma API, `modulo-arp/4_consultarEmpenhosSaldoItem` | Lista empenhos por unidade e tipo; o aplicativo não soma categorias distintas automaticamente. |

O [manual oficial da API, página 116](https://www.gov.br/compras/pt-br/acesso-a-informacao/manuais/manual-dados-abertos/manual-api-compras.pdf#page=116), descreve `saldoAdesao` como saldo disponível para adesão; o OpenAPI e a resposta observada usam `saldoAdesoes`. A razão da diferença de nome não foi confirmada. O [manual antigo do SIASG, página 27](https://www.gov.br/compras/pt-br/acesso-a-informacao/manuais/manual-siasgnet/guia-gesto-de-ata-srp_vfinal.pdf#page=27), descreve uma regra de saldo que considera quantidades aguardando autorização e autorizadas; não foi confirmado que a API atual usa exatamente essa fórmula.

Os limites de 50% por órgão e 200% no total são referências gerais, não substitutos do saldo do Portal ou da análise das exceções. Consulte o [art. 86 da Lei nº 14.133/2021](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14133.htm) e as condições aplicáveis à ata.

## Funcionamento técnico

- `POST /api/atas/adesoes` valida `numeroAta`, `unidadeGerenciadora`, `numeroItem` e `quantidadeAta`. A busca envia `consultarLista: false`; os detalhes consultam também a lista. A UASG de quem pesquisa não é enviada nesse fluxo.
- Os identificadores de item são strings, preservando zeros à esquerda. O Portal é consultado com até 500 registros por página; a consulta de unidades e adesões limita-se a 100 páginas e a de empenhos a três.
- A consulta de aceite e saldo é independente da consulta da lista. Se a lista falhar, um saldo obtido da unidade gerenciadora continua separado da estimativa e da soma não confirmada de adesões.
- Há no máximo duas requisições simultâneas na consulta de adesões, timeout de 60 segundos por requisição e repetição limitada para HTTP 429 e 503. Lentidão ou falha não demonstram indisponibilidade permanente.
- Resultados elegíveis ficam em cache por até duas horas, com chaves distintas para a consulta apenas de saldo e a consulta completa. **Atualizar saldo agora** ignora o cache. Ao reabrir a seleção salva, saldos antigos são descartados.
- As exportações distinguem saldo informado pelo Portal, estimativa por aderente, status de validação e quantidade desejada para planejamento.

O código relacionado está em `src/lib/adesoes.ts`, `src/lib/saldoAdesao.ts`, `src/lib/filterResults.ts`, `src/app/(dashboard)/buscar/page.tsx` e `src/components/ItemDetailsDrawer.tsx`.

## Verificação realizada

Em 4 de dezembro de 2026, a consulta pública da unidade gerenciadora para a ata `00008/2025`, UASG `200342`, item `00005`, retornou `aceitaAdesao: true` e `saldoAdesoes: 13584`. É uma amostra pontual, sujeita a alteração, e não uma reserva ou garantia de autorização.

Na versão local, passaram 110 testes automatizados, verificação TypeScript, lint dos arquivos alterados e build de produção. A interface foi exercitada com respostas simuladas para aceite confirmado, saldo positivo, zero, saldo ausente, aceite negativo e não confirmado. O pacote Windows local foi gerado e seu iniciador verificado. Isso não valida a escrita em contas reais do Google Sheets ou Excel Online.
