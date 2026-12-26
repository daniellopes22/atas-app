# Migração para aplicativo de mesa (Tauri 2)

Decisão de Daniel em 25/12/2026. Este documento é o plano e o critério de
aceite da migração; o estado de cada fase é atualizado aqui e no CHANGELOG.

> Estado em 26/12/2026: fases 1 e 2 implementadas; fases 3 e 4
> implementadas no código (comandos locais de busca/diagnóstico/
> configuração, esqueletos tipados das consultas HTTPS e planilha local
> com diálogo nativo, cópia de segurança e escrita atômica), mas o
> aplicativo Tauri ainda não foi compilado nas plataformas-alvo — sem
> toolchain Rust no ambiente de desenvolvimento, a validação depende do
> workflow de build ou de máquina com Rust. Fases 5 e 6 não implementadas.

## Proposta aprovada

- **Nada hospedado pelo autor.** Tudo roda localmente na máquina do usuário.
- **Windows 10 ou superior**: executável portátil, sem instalação e sem
  privilégio administrativo (WebView2 do sistema).
- **Linux Mint mais recente**: AppImage portátil, sem instalação e sem admin.
- **Planilha local** criada ou aberta para edição no caminho indicado pelo
  usuário (`.xlsx`/`.ods`), com cópia de segurança antes de editar.
- **Login Google ou Microsoft opcional**, só para criar/editar planilha no
  Google Sheets ou no Excel Online (OAuth PKCE pelo navegador do sistema,
  token no cofre do sistema operacional). Sem login, tudo funciona local.
- **Atualização do aplicativo pelo GitHub Releases**, verificada a cada
  abertura, sempre com aceite do usuário e verificação de assinatura.
- **Dados**: base CSV oficial semanal do repositório de dados abertos,
  importada para índice local SQLite com busca textual (FTS5) e sinônimos;
  API ao vivo para saldo/adesões, com contingência declarada e data da
  última atualização da base.
- **Interface** no Padrão Digital de Governo (gov.br DS) e linguagem simples:
  nenhuma falha vira tela técnica.

## Arquitetura alvo

```text
Interface React (reaproveitada)  ── comandos locais ──  Núcleo Tauri (Rust)
  busca, detalhes, seleção                               ├─ SQLite FTS5 (base CSV)
  planilhas (regras reaproveitadas)                      ├─ arquivos no caminho do usuário
                                                         ├─ OAuth PKCE Google/Microsoft
                                                         └─ atualizador (GitHub Releases)
Fontes oficiais: API de dados abertos · repositório CSV · PNCP · Sheets/Graph
```

## Fases

1. **Fundação** (esta entrega): esqueleto `src-tauri`, ponte de detecção de
   ambiente na interface, workflow de build Windows/Linux e este plano.
2. **Índice SQLite** (implementada em 26/12/2026 no desenho atual, ainda
   sem compilação Tauri): importação da base oficial semanal para SQLite
   FTS5 via `node:sqlite` embutido, sinônimos do domínio, ranking, filtros
   estruturados e varredura CSV como reserva declarada. Medido ao vivo:
   importação única de ~60 s (519.811 itens vigentes), busca
   "microcomputador ssd" em 0,28 s contra 6,3 s da varredura, mesmos 325
   itens; "computador ssd" encontra 332 com o sinônimo declarado.
3. **Comandos locais** (implementada no código em 26/12/2026, sem
   compilação Rust validada): `diagnostico`, `buscar_local` sobre o índice
   SQLite da fase 2 (mesmo arquivo/formato, sinônimos e filtros) e
   `configuracao_local` no núcleo Rust; interface roteia a busca na base
   local para o comando quando roda no aplicativo de mesa, com erro em
   linguagem de agente e reserva da rota web fora dele. Saldo/adesões,
   preço praticado, unidades, objeto e regularidade são comandos tipados
   que declaram não estar migrados (esqueleto) — a migração HTTPS dessas
   consultas é trabalho seguinte, sem resultado inventado.
4. **Planilha local** (implementada no código em 26/12/2026, sem compilação
   Rust validada): diálogos nativos de abrir/salvar (plugin dialog,
   capabilities só de diálogo), leitura da planilha indicada e escrita
   direta no caminho escolhido com cópia de segurança (`.bak-<carimbo>`),
   escrita atômica (temporário na mesma pasta + renomear), detecção de
   arquivo aberto no Excel (trava `~$`) ou sem permissão com erro em
   linguagem de agente. O conteúdo reaproveita o mapeamento existente
   (abas Consumo/Permanente/Contratos, fórmulas de saldo, sem duplicar
   itens, atualização de coincidências); no navegador continua
   exportar/importar cópia. Diálogo nativo e escrita real só validados em
   máquina Windows/Linux com o aplicativo compilado.
5. **Login opcional**: OAuth PKCE Google/Microsoft e escrita em
   Sheets/Excel Online a partir da máquina do usuário.
6. **Distribuição**: release portátil Windows + AppImage, atualizador
   assinado, aplicação à SignPath Foundation (assinatura gratuita para
   código aberto) e bateria de testes nas plataformas-alvo.

## Critérios de aceite

- Abre no Windows 10+ e no Linux Mint atual sem instalar e sem admin.
- Pesquisa por especificação funciona sem a API (base local) e declara a
  contingência com a data da última atualização da base.
- Cria e edita planilha no caminho escolhido; arquivo bloqueado ou sem
  permissão gera mensagem simples, sem perda da seleção.
- Sem login, nenhuma função local é bloqueada.
- Atualização oferecida na abertura, aplicada só com aceite e assinatura
  verificada; falha de atualização mantém a versão anterior funcionando.
- Testes automatizados verdes e documentação atualizada a cada fase.

## Riscos conhecidos

- SmartScreen até a assinatura/reputação (SignPath Foundation).
- WebView2 ausente em Windows 10 muito antigo; WebKitGTK/FUSE no Linux.
- Proxy/firewall de órgão bloqueando GitHub ou fontes oficiais: o
  aplicativo degrada para cache/base local e declara cada fonte.
- Consentimento institucional pode barrar o login Google/Microsoft: o
  caminho local é a alternativa equivalente.
