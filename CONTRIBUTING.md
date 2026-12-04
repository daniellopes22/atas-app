# Contribuindo

Contribuições são bem-vindas. Antes de abrir uma proposta, leia o README e a licença GPL-3.0-or-later.

## Preparar o ambiente

1. Use uma versão do Node.js compatível com `package.json` e instale as dependências com `npm ci`.
2. Copie `.env.example` para `.env.local` somente se precisar testar autenticação ou serviços opcionais. Não inclua segredos em commits.
3. Crie uma branch a partir de `main`, por exemplo `feat/filtro-vigencia` ou `fix/importacao-ods`.
4. Faça alterações pequenas, mantenha a linguagem da interface adequada a equipes administrativas e acrescente testes para mudanças comportamentais.

## Verificações

Antes de enviar a proposta, execute:

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

Testes que dependem de navegador e atualização de arquivos `.xlsx`/`.ods` também devem ser executados conforme as instruções do README. Informe qualquer teste que não pôde ser executado.

## Commits e branches

Use mensagens no padrão Conventional Commits:

- `feat: adiciona filtro por vigência`
- `fix: preserva fórmulas ao atualizar ods`
- `docs: explica configuração do Microsoft Entra`
- `test: cobre cálculo de saldo pendente`
- `build: atualiza dependências`

Use branches curtas e descritivas, como `feat/...`, `fix/...`, `docs/...` ou `test/...`. Não envie commits diretamente para `main`.

## Issues e pull requests

Use os modelos em `.github/ISSUE_TEMPLATE/` para relatar erros ou propor melhorias. Não inclua credenciais, tokens, dados pessoais, planilhas institucionais ou informações de processos reais. Descreva os passos para reproduzir, o resultado esperado e o observado; remova dados identificáveis das capturas.

Abra um pull request para `main` com resumo, motivação, testes executados, limitações e mudanças visíveis na interface. Mantenha o escopo da proposta focado e responda às solicitações de revisão antes do merge.

## Segurança e responsabilidade

Para vulnerabilidades, não abra uma issue pública: siga o procedimento descrito em `SECURITY.md`. Os cálculos de saldo e consultas de regularidade são auxiliares e não substituem conferência oficial ou análise do processo.
