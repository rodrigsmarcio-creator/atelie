# ATL-224 · Prática livre que conta como estudo do dia

Estado: aprovado em 2026-12-28 pela esteira da noite (o Márcio liberou o plano nesta
noite); **PROVISÓRIO, aguardando revisão do Márcio**. Exceção à ordem da D-143, pedida por ele
para esta noite.

## 1. Problema

1. No cenário "a Jane nunca avalia", a ofensiva fica inteira até o dia 34 e zera no dia 35,
   porque a sessão não tem mais nada (`session-simulation.test.ts`, D-120).
2. Pela D-109 a Jane só corrige quando o Márcio pede pelo Duet. Os avisos do ATL-192 ajudam,
   mas qualquer atraso na correção ainda pode zerar a ofensiva.

**Pronto quando:** existe uma prática livre que só aparece quando a sessão do dia não tem
mais nada, conta para a ofensiva e não muda mais nada (D-140).

## 2. O que foi verificado

- A ofensiva (`core/src/streak/streak.ts`) conta qualquer tentativa por dia; recebe a lista
  de tentativas.
- Todo o Gregor lê as tentativas de dois lugares do banco: `getStateSnapshot`
  (`db/src/queries/snapshot.ts`, para sessão, XP, ofensiva, avisos, Ofícios) e `selectLogs`
  (`db/src/queries/history.ts`, para provas, FSRS, `memory:rebuild`, progresso por dimensão,
  importação de notas).
- As outras leituras de `review_logs` são da Explicação (`jane-requests.ts`,
  `import/grades.ts`), que a prática livre não aceita, ou só perguntam se o item já foi
  respondido (`import/state.ts`, `import/run.ts`), e aí a prática livre conta, de propósito:
  a questão já foi vista.
- Mudar o CHECK de `mode` obrigaria a recriar `review_logs` (o registro bruto). Uma coluna nova
  com `ADD COLUMN` não recria nada, como a migration 0002.

## 3. Decisões (D-151, PROVISÓRIA)

1. **Marcação:** coluna `free_practice` (0 ou 1, padrão 0) em `review_logs`, por `ADD COLUMN`.
2. **Uma fronteira só:** `getStateSnapshot` e `selectLogs` deixam a prática livre de fora.
   Assim provas, domínio, confiança, reforço, fixação, FSRS, `memory:rebuild`, XP (com o
   "primeiro acerto do dia"), acerto de hoje, cota de cartões novos, teto de Fluência, vez do
   rodízio e fase Aprender ignoram a tentativa sem mudar nenhuma dessas funções. Só a ofensiva
   soma a prática livre de volta (`/api/progress` e a resposta de `POST /api/review`).
3. **Itens:** já respondidos antes (nada inédito), sem Explicação, de matéria não arquivada,
   que não vencem hoje (o que vence é da sessão), e "já provados ou de intervalo longo": a
   dimensão do item já tem prova no Ofício, ou a revisão está a `FREE_PRACTICE_MIN_DAYS` dias
   ou mais (7, hipótese), para a prática não facilitar a revisão que vem. Ordem: o que vence mais cedo primeiro; até
   `FREE_PRACTICE_ITEMS` (10, hipótese). Cartões entram: a nota não muda o FSRS.
4. **Quando aparece:** só quando a sessão do dia (a escolhida, ou a do modo pedido) tem os 4
   blocos pulados (D-118: nunca é barreira nem atalho).
5. **Gravação:** `POST /api/review` com `freePractice: true`. Confere o item (as regras do 3);
   não confere a sessão, porque a resposta não muda nada além da ofensiva. Sem rodada de
   problemas. Devolve sem prova, sem XP e com a próxima revisão de antes.
6. **Medição por N dias** (pedida no ticket): com a prática livre, a ofensiva deixa de
   depender de quando a Jane corrige, então medir "quantos dias até zerar se ele pedir a cada
   N dias" deixa de ser preciso. O teste da simulação registra o dia em que ela zerava (35) e
   mostra que agora não zera nas 6 semanas.

Alternativas: valor novo em `mode` (recria a tabela); tabela separada (o ticket pede a marca
em `review_logs`, e a ofensiva leria duas tabelas); conferir cada função do Gregor (muitas
mudanças, fácil esquecer uma). Desfazer: a migration 0003 tem o `down`; tirar o filtro e o
campo do código.

## 4. Subtarefas

1. Migration 0003 e schema, testadas em banco temporário (up, down e up de novo).
2. Gregor: `freePractice(state, session)` e `isFreePracticeItem`, com `FREE_PRACTICE_ITEMS`.
3. Banco: filtro nas duas leituras, `getFreePractice`, `recordReview` com `freePractice`,
   ofensiva com a prática livre.
4. Rota `GET /api/practice` e o campo novo no `POST /api/review`.
5. Docs (01, 03, 04, 06), skills `atelie-gregor` e `atelie-dados`.

## 5. Riscos

- Uma leitura nova de `review_logs` no futuro que esqueça o filtro. Mitigação: o teste que
  grava uma prática livre e confere que snapshot, provas, memória, XP, plano e
  `memory:rebuild` ficam iguais.
- Não há tela: a prática livre só existe pela API até o Praticar ganhar o botão.

## 6. Testes

- Migration em banco temporário; CHECK da coluna.
- Gregor: lista vazia com sessão por fazer; itens certos; ordem; limite.
- Banco: certa ou errada, a prática livre não muda provas, domínio, memória, XP, o plano de
  amanhã nem o `memory:rebuild`; conta na ofensiva; recusas (Explicação, inédito, vence hoje,
  rodada, item arquivado).
- Simulação "a Jane nunca avalia": a ofensiva não zera nas 6 semanas.
