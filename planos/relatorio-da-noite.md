# Relatório da rodada da noite (28/12/2026)

Atualizado a cada ticket. Escrito em português simples. Nada foi juntado na `main`: o merge
é seu. Nenhum ticket foi marcado como Concluído no Jira (as subtarefas estão "Em análise").

## 1. O que ficou pronto

### ATL-232 · Rotas que faltam para as telas (pronto, 5 PRs)

| Subtarefa | O que faz | PR |
|---|---|---|
| ATL-240 | Abre um Ofício: texto de estudo, recomendações e materiais | [#62](https://github.com/rodrigsmarcio-creator/atelie/pull/62) |
| ATL-241 | Barras de progresso de cada dimensão ("7 de 9") | [#63](https://github.com/rodrigsmarcio-creator/atelie/pull/63) |
| ATL-242 | Lista de exercícios de qualquer Ofício | [#64](https://github.com/rodrigsmarcio-creator/atelie/pull/64) |
| ATL-243 | Domínio geral e por matéria, para o Painel e a Ficha | [#65](https://github.com/rodrigsmarcio-creator/atelie/pull/65) |
| ATL-244 | Busca de itens por lista, para a tela de Cartões | [#66](https://github.com/rodrigsmarcio-creator/atelie/pull/66) |

Cada branch passou sozinha em testes, lint e tipos. As 5 juntas também (1810 testes).

**Ordem de merge:** #62 primeiro. Depois #63 e #64 (saem do #62; depois do merge dele, peça
um rebase). #65 e #66 em qualquer ordem. Entre eles só há conflito em linhas vizinhas de
`docs/01-arquitetura.md` e `docs/06-decisoes.md`: manter as duas linhas.

## 2. Decisões que tomei (todas PROVISÓRIAS, em `docs/06-decisoes.md`)

Revise primeiro:

1. **D-148 · Como calcular o domínio da matéria.** Somei as dimensões provadas de todos os
   Ofícios e dividi pela soma das que se aplicam. A outra opção era a média das porcentagens
   dos Ofícios (aí um Ofício com 2 dimensões pesaria igual a um com 5).
2. **D-147 · Exercícios de um Ofício fora do bloco 2.** Usam o tempo do Ofício (como você
   decidiu na D-142), mas tiro os exercícios que já estão em outro bloco do dia e respeito o
   limite de 6 de Fluência por dia, para não repetir nem atrapalhar a prova.
3. **D-146 · Barras de progresso.** Saem da mesma conta que dá a prova, então nunca mostram
   "cheio" sem a prova sair. Dimensão já provada aparece como provada.

As outras: D-145 (o Ofício aberto tem rota própria) e D-149 (busca por lista de itens).

## 3. O que travou

Nada até agora.

## 4. Como testar

- Tudo: `pnpm test`, `pnpm lint` e `pnpm -r build` na branch.
- Com o app rodando (`pnpm dev`), no navegador:
  - `http://localhost:3000/api/skills/<ID do Ofício>`: texto de estudo, materiais e barras.
  - `http://localhost:3000/api/skills/<ID do Ofício>/exercises`: a lista de exercícios.
  - `http://localhost:3000/api/progress`: agora com o domínio por matéria.
  - `http://localhost:3000/api/items?ids=<ID1>,<ID2>`: os itens dessa lista.

## 5. Riscos e o que não consegui verificar

- No ATL-242, não consegui montar um teste que mostre a diferença entre usar a hora do
  plano gravado e a hora do pedido: no seed, a sessão não muda de hora em hora.
- As rotas novas ainda não têm tela usando; o formato pode precisar de ajuste quando as
  telas forem feitas.
