# ATL-189 · Resposta depois da meia-noite conta no dia da abertura (D-116)

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**.

## 1. Problema
1. Toda regra que pensa em "dia" usa a hora do envio (`at`). Aberta às 23h50 e enviada às
   00h05, a tentativa cai no dia seguinte, e a ofensiva perde o dia se era a única (D-116).
2. A conversão "hora → dia" está repetida em cada módulo (`dayOf(attempt.at)`): mudar a regra
   em um e esquecer outro deixa ofensiva, XP e fila discordando sobre o mesmo dia.
3. O FSRS recebe instante e conta o dia de calendário (D-090, D-108); o banco escolhe esse
   instante no `derive-memory`, e o `/api/review` devolve ofensiva e XP pelo `outcomeOf`.
4. Sem limite, abrir às 23h59 e responder dois dias depois viraria atalho (nota da D-125).

**Pronto quando:** uma função central no core dá o instante e o dia que valem para a
tentativa; ofensiva, XP (D-106), "acerto de hoje" (D-092), cartões novos, lista e sessão,
provas e o FSRS usam essa função; `OPENING_TOLERANCE_MINUTES` em `params.ts`; o
`derive-memory` e o `outcomeOf` passam a abertura; `docs/03` (seções 6 e 7, "Entrada e
saída") e `docs/04` atualizados; testes com datas fixas em UTC no core e no banco verdes.

## 2. O que foi verificado
- 1.1 Lugares que convertem a hora da tentativa em dia, todos por `calendarDays` (`calendar.ts:9-16`):
  ofensiva `streak/streak.ts:19`; XP `xp/xp.ts:47-48` (`isRepeatedHit`) e `:76` (`totalXp`);
  acerto de hoje `planner/queue.ts:47`; cartões novos `planner/new-cards.ts:24`; Fluência de
  hoje `planner/study-list.ts:53`; desconto do dia e Explicação de hoje `study-list.ts:95`;
  "feito há N dias" `study-list.ts:120`; fase Aprender `planner/session.ts:67`; vez do rodízio
  `session.ts:104`; "começou hoje" `session.ts:122`; provas (dias da conceitual e mínimo por dia
  da Fluência) com formatador próprio em `mastery/proof.ts:141-143`, usado em `:65` e `:78`.
- 1.2 Não convertem em dia (instante ou flag): erros recentes `mastery/mastery.ts:30` e
  `queue.ts:70` (janela de 14 dias por instante, D-083); ordem por primeira e última tentativa
  `new-cards.ts:77-82`; `waiting.ts` não calcula dia; `split.ts` recebe `startedToday` pronto.
- 2.1 `Attempt.openedAt?` já existe (`types.ts:114-116`) e o snapshot só o põe quando há
  abertura (`packages/db/src/queries/snapshot.ts:248`). `ReviewHistoryEntry` não tem o campo
  (`types.ts:134-150`), e o `toEntry` do banco não o passa (`derive-memory.ts:99`).
- 3.1 `schedule(card, grade, now, timezone)` usa `now` para o dia, para `dueAt = now + intervalo`
  e para `lastReviewAt` (`memory/fsrs-adapter.ts:17-61`); recusa `now` anterior à última revisão
  (`:23-25`). `retrievability` e `needsReview` contam o dia por `lastReviewAt` (`:66-68`,
  `memory/review.ts:43-57`), então seguem o instante que o `schedule` recebeu.
- 3.2 O `derive-memory` ordena por `reviewedAt` (`derive-memory.ts:72-76`) e agenda com
  `log.reviewedAt` (`:121`). O `/api/review` refaz tudo pelo `deriveMemory` (`record-review.ts:383-394`).
- 3.3 `outcomeOf` (`record-review.ts:185-254`): ofensiva por `streak(state.attempts…)` (`:247-251`),
  que já traz `openedAt` pelo snapshot; `isRepeatedHit({ itemId, at })` sem `openedAt` (`:244`);
  `nextDueAt` pelo `deriveMemory` (`:206`). `progress.ts:9-10` usa o snapshot e segue sozinho.
- 3.4 Conflito de ordem: item aberto às 23h50 na aba A, aberto e enviado às 23h58 na aba B, A
  enviado às 00h05. Pelo envio, A vem depois de B; pelo instante que vale (23h50), antes. Agendar
  na ordem do envio com o instante da abertura faria o `schedule` recusar (`fsrs-adapter.ts:23`).
- 4.1 `/api/review` aceita resposta depois de 24 h (D-105) e abertura antiga não expira (D-125):
  sem tolerância no Gregor, uma abertura de dois dias antes puxaria a resposta para trás.

## 3. Opções
**1A (recomendada).** Função central em `calendar.ts`:
`countedAt(attempt: Pick<Attempt, 'at' | 'openedAt'>, timezone): ISODate` devolve `openedAt`
quando a abertura existe, é do **dia anterior** ao do envio (no fuso) e
`at − openedAt ≤ OPENING_TOLERANCE_MINUTES`; senão devolve `at`. Junto, `attemptDays(timezone)`
(curried, como `calendarDays`) devolve o dia de `countedAt`. Abertura no mesmo dia devolve `at`:
nada muda para quem não cruza a meia-noite. Filtros "até `now`" continuam pelo `at` (D-095), e a
ordem das tentativas também. Risco baixo: troca mecânica de `dayOf(a.at)` por `dayOf(a)`.
Desfazer: `countedAt` devolver sempre `at`.
**1B.** Cada módulo decide com a abertura por conta própria. Risco alto (problema 2).

**2A (recomendada).** `OPENING_TOLERANCE_MINUTES = 120`, HIPÓTESE, com origem D-116 e o exemplo
do ticket. Como só puxa para o dia anterior, a abertura que conta é sempre depois das 22h e o
envio antes das 2h. Limite inclusivo (120 min conta). **2B.** 60 min: corta respostas longas de
problemas (5 min por item, mas Explicação 10) sem ganho claro.

**3A (recomendada).** O FSRS recebe `countedAt`: dia, `dueAt` e `lastReviewAt` saem do mesmo
instante, e o dia seguinte conta "1 dia depois" do dia que valeu (D-090, D-108 consistentes). O
`derive-memory` agenda na ordem de `countedAt` (empate por `reviewedAt` e ID), o que resolve 3.4;
as provas continuam na ordem do envio. `createdAt` e `updatedAt` de `memory_states` seguem o
cartão. Custo: `dueAt` até 2 h mais cedo. **3B.** FSRS com o envio e um `day` à parte: `lastReviewAt`
guardaria o envio e a próxima revisão contaria o dia errado. Descartada.

**4A (recomendada).** Provas também usam `attemptDays` (dias da conceitual, mínimo por dia da
Fluência): `ReviewHistoryEntry.openedAt?` e o `toEntry` passa `log.openedAt`. É "o dia da
tentativa" da D-116; sem isso, a mesma resposta contaria num dia para a ofensiva e em outro para
a prova. Prova gravada não muda (`provenKinds`); só há abertura no histórico desde o ATL-211.
**4B.** Deixar provas no envio: incoerente, sem ganho.

## 4. O que não fazer
- Pôr a tolerância no banco ou na rota: a regra é do Gregor (`docs/04-dados.md:247`).
- Mudar o filtro de tentativa futura para `countedAt`: "aconteceu até `now`" é o envio (D-095).
- Mudar a janela de erros recentes (instante, D-083) ou a ordem por primeira/última tentativa.
- Expirar abertura no servidor (D-125, D-118) ou recusar a resposta: a tolerância só escolhe o dia.
- Puxar mais de um dia para trás ou usar a abertura do mesmo dia no FSRS.

## 5. Recomendado
1A, 2A, 3A e 4A: uma regra, um número em `params.ts`, e todos os "dias" de tentativa iguais.
Nova decisão **D-126** (decidida pela esteira, revisar). Limites aceitos e escritos no doc:
às 00h05 a ofensiva mostra o dia anterior mantido e `activeToday: false`; um acerto puxado
para ontem não é "acerto de hoje", então um cartão com passo de 10 min pode voltar ao plano
refeito na madrugada, como já acontece com quem responde às 23h55.

Subtarefas, em ordem:
1. **ATL-212 Dia da tentativa pela hora de abertura, com tolerância.** `countedAt` e
   `attemptDays` em `calendar.ts`; `OPENING_TOLERANCE_MINUTES` em `params.ts`; troca nos
   lugares de 1.1; `ReviewHistoryEntry.openedAt?`; no banco, `derive-memory` (ordem e instante do
   FSRS, `toEntry`) e `outcomeOf` (`isRepeatedHit` com `openedAt`); testes de unidade de
   `countedAt` (mesmo dia, dia anterior dentro e fora, 120 min exatos, dois dias antes, sem
   abertura); `docs/03`, `docs/04`, D-126. Modelo: **Opus** (core e FSRS; o ticket sugeria
   Sonnet, decidido pela esteira). Depende de: ATL-188 (feito).
2. **ATL-213 Meia-noite com datas fixas.** Core: 23h50 (02:50Z) → 00h05 (03:05Z) mantém a
   ofensiva; XP do segundo acerto do dia anterior não paga; `settledToday`, cartões novos e
   Fluência de hoje contam no dia anterior; fora da tolerância e sem abertura contam no envio;
   FSRS com abas cruzadas (3.4) não lança erro; determinismo. Banco: `POST /api/openings` +
   `/api/review` às 00h05 devolve `streak.current` com o dia anterior e `nextDueAt` pelo dia da
   abertura; `memory:rebuild` depois não muda nada. Modelo: Sonnet. Depende de: ATL-212.

## 6. Impacto em docs e testes
- `docs/03-gregor.md`: "Entrada e saída" (`:274-277` diz que nenhuma regra usa a abertura) e
  `ReviewHistoryEntry`; seção 3 (instante do FSRS), 6 e 7 (dia da tentativa), seção 10 (novo
  parâmetro). `docs/04-dados.md:214` e `:247` (o dia é o que o Gregor decide, tolerância).
- `docs/06-decisoes.md`: D-126; a D-116 deixa de dizer "a regra do dia ainda não".
- Testes existentes não devem quebrar: sem `openedAt` (fixture e builders), `countedAt = at`.
  Falta em `params.test.ts` (ATL-212): a tolerância é positiva e menor que um dia, senão o
  "dia anterior" deixaria de ser o único puxado.
- ATL-35 "cita esta regra": a referência fica no `docs/03` (seções 6 e 7), não no Jira.

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: corrigir antes; as correções abaixo são certas e valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| Item aberto às 23h00 e enviado às 00h59 volta na hora: `dueAt` no passado, não é "acerto de hoje", e a resposta seguinte ganha 1 dia de espaçamento | importante | (a) As checagens de "hoje" que existem para não repetir o que ele acabou de fazer (`settledToday`, "começou hoje" em `session.ts`, Fluência de hoje em `study-list.ts`, cota de cartões novos em `new-cards.ts`) contam a tentativa quando o dia contado **ou** o dia do envio é hoje. (b) No `schedule`, intervalo menor que 1 dia conta a partir do envio; `lastReviewAt` e o dia continuam pelo `countedAt`. Testes: `nextDueAt` ≥ envio; item não volta logo depois de respondido |
| Plano refeito de madrugada parecia começo de dia no meio da sessão | importante | Resolvido pela regra (a) acima; o que sobrar fica nos limites aceitos da D-126 |
| Ordenar por `countedAt` em `deriveMemory` mudaria o `lastLog` das provas | importante | Só a entrada de `deriveMemoryStates` (FSRS) é ordenada por `countedAt`; `chronological` e `logsBySkill` continuam pelo `reviewedAt`. Teste de prova completada pela tentativa de abas cruzadas |
| ATL-212 entrava sem testes de comportamento | importante | Divisão por pacote. ATL-212: core (`countedAt`, `attemptDays`, `OPENING_TOLERANCE_MINUTES`, as trocas, a regra (a) e (b), testes de meia-noite do core, `docs/03`, D-126). ATL-213: banco (`derive-memory`, `toEntry`, `outcomeOf`, testes de rota com `/api/openings` + `/api/review` às 00h05, rebuild igual ao ao vivo, `docs/04`) |
| `createdAt`/`updatedAt` de `memory_states` ambíguos | menor | Os dois saem do `countedAt` (o primeiro e o último) |
| `until` do `outcomeOf` | menor | Continua pelo envio; citado no plano |
| Vez do rodízio e fase Aprender podem mudar no plano refeito depois da meia-noite | menor | Linha nos limites aceitos da D-126 |
| "Feito há N dias" em `study-list.ts` pelo maior `at` | menor | `lastAt` guarda a tentativa inteira e aplica `attemptDays` a ela |
| Rebuild depois do deploy muda dados antigos com abertura | menor | Nota na D-126: rodar `memory:rebuild` sem `--apply` depois do merge e conferir |
| Abas cruzadas no lugar errado | menor | Teste no banco (ATL-213): A (aberto 23h50, enviado 00h05), B (23h58/23h58), C (23h45/00h10); resultado ao vivo igual ao rebuild; reenvio de A devolve o mesmo resultado |
