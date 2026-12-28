# Relatório da rodada da noite (28/12/2026)

Atualizado a cada ticket. Escrito em português simples. Nada foi juntado na `main`: o merge
é seu. Nenhum ticket foi marcado como Concluído no Jira: os 4 tickets e as 5 subtarefas do
ATL-232 estão "Em análise" (o ATL-232 em si, "Em andamento").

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

### ATL-239 · Revisões vencidas que não cabem no bloco 1 (pronto, 1 PR)

[#67](https://github.com/rodrigsmarcio-creator/atelie/pull/67). Quando sobram exercícios de
revisão atrasados, o primeiro bloco da sessão fica maior: usa primeiro o tempo que sobra no
reforço e nos cartões e, se faltar, pega até 6 minutos da matéria nova (3 na Curta), sem
tirar a vez de nenhuma matéria. A sessão nunca passa do tempo total.

Simulei um aluno que segue o app por 8 semanas, com 5 sorteios diferentes:
- Exercícios atrasados que ficam sem fazer: de 20,8 para 12,4 por dia na Completa (de 12,6
  para 5,1 na Curta). A fila ainda cresce, mas bem mais devagar.
- Custo: o aluno simulado ganhou 8% menos provas na Completa (2% na Curta). A simulação não
  mostra o lado bom (lembrar melhor por revisar em dia), porque nela o acerto é sempre 85%.

**Ordem de merge:** independente dos PRs do ATL-232; só conflita na tabela de decisões
(manter as duas linhas).

### ATL-224 · Prática livre (pronto, 1 PR)

[#68](https://github.com/rodrigsmarcio-creator/atelie/pull/68). Quando a sessão do dia termina,
aparece uma prática com até 10 exercícios ou cartões que você já respondeu antes. Fazer pelo
menos um conta como dia de estudo para a ofensiva, e nada mais muda: não dá XP nem prova, o
erro não pesa e a próxima revisão fica igual (como você decidiu na D-140). Na simulação em que
a Jane nunca corrige, a ofensiva zerava no dia 35; agora não zera nas 6 semanas.

Foi feito antes das telas, como você liberou para esta noite. Ainda não tem botão na tela:
existe só pela API, até o Praticar ganhar o botão.

**Ordem de merge:** independente dos outros PRs. Um teste guarda um valor fixo que muda com
números novos (o "hash do plano"): ele muda aqui e no #67. Quem entrar depois precisa só
recalcular esse valor; peça isso numa sessão, que é rápido.

### ATL-231 · Limpeza do código da rodada 5 (pronto, 1 PR)

[#69](https://github.com/rodrigsmarcio-creator/atelie/pull/69). Só arrumação: tirei código
repetido, separei partes que faziam duas coisas e acrescentei os testes que faltavam. Nada
muda para você na tela nem nos comandos.

### Conferência final: tudo junto

Juntei os 8 PRs numa branch de teste (apagada depois, sem push): 1851 testes passam, lint e
tipos ok. Os conflitos que aparecem ao juntar são estes, todos pequenos:

- `docs/06-decisoes.md`, `docs/01-arquitetura.md` e a skill do Gregor: linhas novas no mesmo
  lugar. Manter todas.
- `packages/core/src/index.ts` (#69 com #63): manter as duas mudanças.
- `packages/db/src/queries/progress.ts` (#68 com #65): juntar o domínio por matéria do #65 com
  a prática livre do #68 na ofensiva.
- `plans.test.ts`: o valor fixo do "hash do plano" muda com cada número novo. Com tudo junto,
  ele é `c879a818b157bae3c2d48a5dd31f07d4f8acab44a7fffa88d9cc53cb2948de6c`.

### Ordem de merge sugerida

1. #62 (ATL-240), depois #63 (ATL-241) e #64 (ATL-242), que saem dele.
2. #65 (ATL-243) e #66 (ATL-244).
3. #67 (ATL-239).
4. #68 (ATL-224).
5. #69 (ATL-231).

Depois de cada merge, peça numa sessão o rebase do próximo: os conflitos acima são de
encaixe, não de regra.

## 2. Decisões que tomei (todas PROVISÓRIAS, em `docs/06-decisoes.md`)

Revise primeiro:

1. **D-151 · Prática livre (ATL-224).** Pontos a olhar: a gravação aceita a prática livre
   mesmo se a sessão voltou a ter o que fazer (por exemplo, depois da meia-noite); dá para
   exigir a sessão vazia também ali. E os dois números novos (10 itens; só itens cuja revisão
   está a 7 dias ou mais, ou de dimensão já provada) são chute.
2. **D-150 · Fila de revisões (ATL-239).** Você deixou a escolha da opção para esta noite.
   Pontos a olhar: no dia de fila grande o primeiro bloco chega a 44 min na Completa, e o
   aluno simulado ganha menos provas. Se achar demais, dá para pôr um teto no primeiro bloco
   ou baixar o número de 6 min. Para desfazer, é uma linha.
3. **D-148 · Como calcular o domínio da matéria.** Somei as dimensões provadas de todos os
   Ofícios e dividi pela soma das que se aplicam. A outra opção era a média das porcentagens
   dos Ofícios (aí um Ofício com 2 dimensões pesaria igual a um com 5).
4. **D-147 · Exercícios de um Ofício fora do bloco 2.** Usam o tempo do Ofício (como você
   decidiu na D-142), mas tiro os exercícios que já estão em outro bloco do dia e respeito o
   limite de 6 de Fluência por dia, para não repetir nem atrapalhar a prova.
5. **D-146 · Barras de progresso.** Saem da mesma conta que dá a prova, então nunca mostram
   "cheio" sem a prova sair. Dimensão já provada aparece como provada.

As outras: D-145 (o Ofício aberto tem rota própria) e D-149 (busca por lista de itens).

## 3. O que travou

Nada travou. Uma observação: o ticket do ATL-224 pedia medir "quantos dias até a ofensiva
zerar se você pedir à Jane a cada N dias". Com a prática livre, a ofensiva deixou de depender
de quando a Jane corrige, então essa medida ficou sem sentido; expliquei isso na D-151.

## 4. Como testar

- Tudo: `pnpm test`, `pnpm lint` e `pnpm -r build` na branch.
- Com o app rodando (`pnpm dev`), no navegador:
  - `http://localhost:3000/api/skills/<ID do Ofício>`: texto de estudo, materiais e barras.
  - `http://localhost:3000/api/skills/<ID do Ofício>/exercises`: a lista de exercícios.
  - `http://localhost:3000/api/progress`: agora com o domínio por matéria.
  - `http://localhost:3000/api/items?ids=<ID1>,<ID2>`: os itens dessa lista.
  - `http://localhost:3000/api/practice`: a prática livre; aparece quando a sessão do dia
    termina (antes disso diz "a sessão de hoje ainda tem o que fazer").
  - `http://localhost:3000/api/session`: com muitas revisões atrasadas, o primeiro bloco
    fica maior e o motivo diz "fila de revisões" e de onde vieram os minutos.

## 5. Riscos e o que não consegui verificar

- Não rodei nada no seu PC nem no `data/atelie.db`, e nenhuma tela foi tocada.
- As simulações usam um aluno artificial; elas mostram tendência, não o uso real.
- No ATL-242, não consegui montar um teste que mostre a diferença entre usar a hora do
  plano gravado e a hora do pedido: no seed, a sessão não muda de hora em hora.
- ATL-239: a simulação usa um aluno artificial (acerto fixo, estuda todo dia). O efeito real
  na memória só dá para ver com uso de verdade.
- ATL-224: a migration nova (0003) só acrescenta uma coluna e foi testada num banco
  temporário; não rodei no seu `data/atelie.db`. Rode `pnpm db:migrate` depois do merge.
- As rotas novas ainda não têm tela usando; o formato pode precisar de ajuste quando as
  telas forem feitas.
