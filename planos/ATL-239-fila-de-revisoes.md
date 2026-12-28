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

Essa primeira rodada usou uma semente só e versões provisórias do código, que não ficaram
na branch; serve para comparar as opções entre si, não como número final.

**Recomendada e escolhida: B depois A.** O bloco 1 usa **primeiro** o tempo que os blocos
3 e 4 não usaram e, **só se ainda faltar**, até **6 min** do bloco 2 (**3 na Curta**):
antes os minutos que o bloco 2 não usou e, depois, os da matéria nova, sem descer o teto do
bloco 2 abaixo de 10 min por matéria que entrou hoje. Se, com o teto menor, o rodízio
trocaria quem entra no bloco 2, a fila fica só com a sobra dos blocos 3 e 4. Conta só o que
nem o bloco 1 nem o reforço trazem.

Medida final: o código da branch, 56 dias, **5 sementes** (239, 1, 2, 3, 4). Faixa entre as
sementes, média entre parênteses:

| | Sobra por dia, 3 últimas semanas | Atraso médio, 3 últimas semanas | Provas | Bloco 2 | Maior bloco 1 |
|---|---|---|---|---|---|
| Completa, hoje | 11,5 a 27,1 (20,8) | 1,8 a 2,5 dias | 140 a 162 (149) | 50 min | 14 min |
| Completa, com a regra | 10,3 a 17,1 (12,4) | 1,6 a 1,9 dias | 132 a 145 (137) | 48 a 50 min | 34 a 44 min |
| Curta, hoje | 8,1 a 16,9 (12,6) | 1,9 a 2,9 dias | 67 a 73 (70) | 25 min | 8 min |
| Curta, com a regra | 4,2 a 6,4 (5,1) | 1,3 a 1,9 dias | 65 a 72 (68) | 24 a 25 min | 20 a 26 min |

- A sobra **cresce bem mais devagar**, mas não para em todas as sementes: na semente 1 da
  Completa ela chega a 20 por dia nas 2 últimas semanas (34 sem a regra).
- As provas **caem**: de 3% a 12% na Completa (8% na média) e de 0 a 10% na Curta (2% na
  média). O custo vem dos minutos de exercício a mais no começo da sessão, não só do bloco 2.
- **Viés da simulação:** o acerto é fixo em 85%, então revisar em dia não melhora nada no
  modelo; na vida real, o atraso menor deve segurar mais a memória. A simulação mede só o
  custo da regra, não o ganho dela.
- O bloco 1 chega a 44 min na Completa e 26 na Curta, no dia em que a fila é grande. É a
  primeira coisa a revisar: se for demais, um teto para o bloco 1 resolve.

Risco médio: muda o tamanho dos blocos, custa provas no modelo e os testes que dependiam do
teto antigo. Desfazer: `reviewShift` devolvendo `null` (a sessão volta à de antes) e
`REVIEW_FROM_NEW_MAX` sai de `params.ts`.

## 4. O que não fazer

- Aumentar o bloco 1 de vez (tirar tempo fixo do reforço): o reforço dos erros vem antes
  das revisões atrasadas (D-107) e perderia tempo mesmo quando não há fila.
- Tirar mais de 6 min da matéria nova: na primeira rodada, 20 min seguraram a fila, mas
  custaram 20% a 24% das provas.
- Tirar da matéria nova o mínimo de uma matéria que entrou hoje: com 5 matérias de peso
  igual na Completa, uma perderia a vez no rodízio.
- Mexer no plano personalizado: lá o Márcio escolheu os minutos, e as revisões já se juntam
  (D-129).
- Passar do total do modo: os blocos 3 e 4 ficam com o que já usavam.

## 5. Recomendado

Uma subtarefa (Gregor, Opus): `reviewShift` no `recommendedSession`. A sessão é montada uma
vez; se sobram vencidos fora do bloco 1, ela é montada de novo com o bloco 1 maior. Motivo no
bloco 1 ("fila de revisões: N exercícios vencidos não cabiam nos blocos 1 e 3", "+N min que
sobravam nos blocos 3 e 4", "+N min que o bloco 2 não usou", "+N min da matéria nova"), no
bloco 2 ("N min para a fila de revisões do
bloco 1") e no bloco que cedeu tudo ("os N min do bloco foram para a fila de revisões do
bloco 1"). Número novo: `REVIEW_FROM_NEW_MAX = { completa: 6, curta: 3 }`, hipótese.

## 6. Impacto em docs e testes

- `docs/03-gregor.md` (seção 5), skill `atelie-gregor`, `docs/06-decisoes.md` (D-150).
- Teste novo de simulação (8 semanas, Completa e Curta, semente 239): falha sem a regra (a
  sobra das 3 últimas semanas fica em 17,6 e 8,1 por dia) e passa com ela (11,2 e 6,4); o
  bloco 2 nunca cede mais que o teto da regra, lido no motivo dele.
- Testes novos: 5 matérias de peso igual na Completa continuam todas no bloco 2 com a fila
  (a regra não tira a vaga de nenhuma); Ofícios curtos que deixam tempo sem uso no bloco 2 não
  perdem vaga; no rodízio da Curta (40/30/30), as mesmas matérias entram com e sem a fila, em
  3 dias seguidos; o reforço de 1 min com só um erro é pulado com
  "o bloco de 1 min não comporta nenhum exercício".
- Testes que usavam o teto antigo do bloco 1 como cenário (`session.test.ts`,
  `fixation.test.ts`, `session-params.test.ts`): o cenário ganhou mais vencidos, para
  continuar testando o que testava (o que não coube vai para o reforço, o sorteio não muda
  quem entra, a armadilha antes dos vencidos); os números esperados seguem a regra nova.
  O valor fixo do teste do hash do plano mudou porque o número novo entra no hash (o próprio
  teste diz que isso é esperado com parâmetro novo).
  Nenhum teste foi apagado nem pulado. Um teste novo guarda o "bloco de 1 min não comporta
  nenhum cartão", que a regra tirou do cenário antigo.
