# ATL-239 · As revisões vencidas não cabem no bloco 1

Estado: aprovado em 2026-12-28 pela esteira da noite (o Márcio liberou a escolha da opção
nesta noite); **PROVISÓRIO, aguardando revisão do Márcio**.

## 1. Problema

1. Quem segue o app todo dia acumula exercícios vencidos mais rápido do que o bloco 1
   (15 min, 7 exercícios na Completa) dá conta. O reforço ajuda só com os Ofícios em
   "Precisa revisar". Nada no Gregor segura isso: o tempo de um bloco que sobra não vai para
   outro (D-024).
2. O que sobra fica para o dia seguinte e atrasa mais; a fila cresce.

**Pronto quando:** uma regra no Gregor, escolhida pelos números de uma simulação de todas
as opções, faz a fila parar de crescer sem tirar a matéria nova de quem segue o app (D-118).

## 2. O que foi verificado

1.1 O bloco 1 tem teto fixo de 15 min (8 na Curta) e 2 min por exercício
    (`packages/core/src/params.ts`, `BLOCK_MINUTES_FULL`, `MIN_PER_MINI`).
1.2 O reforço só traz vencidos de Ofício com erro recente ou "Precisa revisar"
    (`packages/core/src/planner/session.ts`, `buildSession`, `weak`).
1.3 O plano personalizado já junta as revisões: o bloco 1 usa primeiro e o 3 fica com o
    resto (D-129). O recomendado não.
2.1 **Medida nova** (o ticket pediu medir de novo depois do ATL-237). Simulação em
    `packages/core/src/planner/session-review-load.test.ts`: duas matérias (60/40), Ofícios
    de 25 min em cadeia, conteúdo no mínimo do docs/09 (4 conceituais, 8 de fluência, 5
    problemas, 2 gerais, 1 Explicação, 6 cartões); o aluno faz tudo o que a sessão lista,
    acerta 85% (sorteio com semente), estuda todo dia às 19h; a Jane aprova as Explicações
    na manhã seguinte. Limites: aluno artificial, acerto fixo, sem dia de folga.

Resultado de hoje (sem regra), 70 dias, Completa: vencidos que sobram sem fazer, em média
por dia em cada semana: **8, 14, 10, 11, 15, 16, 14, 22, 37, 29**. O atraso médio vai de 1
para 2,8 dias. Na Curta: 3, 3, 6, 4, 4, 4, 10, 10, 14, 11.

## 3. Opções (cada uma simulada, 70 dias, Completa)

| Opção | Sobra por dia (sem. 1 → 10) | Provas em 70 dias | Bloco 2 (min/dia) |
|---|---|---|---|
| C · deixar como está (só mostrar a fila no Painel) | 8 → 37, 29 (cresce) | 173 | 45 |
| B · bloco 1 usa a sobra dos outros blocos | 7 → 22, 11 (cresce mais devagar) | 175 | 48 |
| A · tirar até 20 min da matéria nova quando a fila passa do bloco 1 | 7 → 5, 9 (estável) | 132 (−24%) | 35 |
| A com até 10 min | 7 → 9, 16 (volta a crescer) | 137 (−21%) | 41 |
| A+B (A primeiro), até 20 min | 7 → 5, 4 (estável) | 139 (−20%) | 36 |
| A+B (A primeiro), até 6 min | 7 → 7, 9 (estável) | 154 (−11%) | 44 |

**Recomendada e escolhida: B depois A.** O bloco 1 usa **primeiro** o tempo que os blocos
3 e 4 não usaram e, **só se ainda faltar**, tira até **6 min** da matéria nova (**3 na
Curta**). Medida final (56 dias, a regra como ficou no código):

| | Sobra por dia, semanas 1 → 8 | Atraso médio | Provas | Bloco 2 |
|---|---|---|---|---|
| Completa, hoje | 8, 14, 10, 11, 15, 16, 14, 22 | 1 → 2,2 dias | 146 | 50 min |
| Completa, com a regra | 7, 5, 7, 8, 6, 8, 8, 13 | 0,9 → 1,5 (2,5 na última) | 141 (−3%) | 47 min |
| Curta, hoje | 3, 3, 6, 4, 4, 4, 10, 10 | 1 → 2,9 dias | 69 | 25 min |
| Curta, com a regra | 2, 3, 3, 2, 2, 3, 6, 4 | 1 → 1,2 (2,3 na 7ª) | 75 (+9%) | 24 min |

Na Curta a regra até ganha provas: revisar em dia deixa o aluno acertar mais na matéria
nova (no modelo, acerto fixo; o ganho vem da ordem dos itens). Risco baixo a médio: muda o
tamanho dos blocos e os testes que dependiam do teto antigo. Desfazer: `reviewShift`
devolvendo `null` (a sessão volta à de antes) e `REVIEW_FROM_NEW_MAX` sai de `params.ts`.

## 4. O que não fazer

- Aumentar o bloco 1 de vez (tirar tempo fixo do reforço): o reforço dos erros vem antes
  das revisões atrasadas (D-107) e perderia tempo mesmo quando não há fila.
- Tirar mais de 6 min da matéria nova: a fila para de crescer já com 6, e cada minuto a
  mais custa provas.
- Mexer no plano personalizado: lá o Márcio escolheu os minutos, e as revisões já se juntam
  (D-129).
- Passar do total do modo: os blocos 3 e 4 ficam com o que já usavam.

## 5. Recomendado

Uma subtarefa (Gregor, Opus): `reviewShift` no `recommendedSession`. A sessão é montada uma
vez; se sobram vencidos fora do bloco 1, ela é montada de novo com o bloco 1 maior. Motivo no
bloco 1 ("fila de revisões: N exercícios vencidos não cabiam no bloco", "+N min que sobravam
nos blocos 3 e 4", "+N min da matéria nova"), no bloco 2 ("N min para a fila de revisões do
bloco 1") e no bloco que cedeu tudo ("os N min do bloco foram para a fila de revisões do
bloco 1"). Número novo: `REVIEW_FROM_NEW_MAX = { completa: 6, curta: 3 }`, hipótese.

## 6. Impacto em docs e testes

- `docs/03-gregor.md` (seção 5), skill `atelie-gregor`, `docs/06-decisoes.md` (D-150).
- Teste novo de simulação (8 semanas, Completa e Curta): falha sem a regra (a sobra das 3
  últimas semanas fica em 17,3 e 8 por dia) e passa com ela (9,7 e 4,3).
- Testes que usavam o teto antigo do bloco 1 como cenário (`session.test.ts`,
  `fixation.test.ts`, `session-params.test.ts`): o cenário ganhou mais vencidos, para
  continuar testando o que testava (o que não coube vai para o reforço, o sorteio não muda
  quem entra, a armadilha antes dos vencidos); os números esperados seguem a regra nova.
  Nenhum teste foi apagado nem pulado. Um teste novo guarda o "bloco de 1 min não comporta
  nenhum cartão", que a regra tirou do cenário antigo.
