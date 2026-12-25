# ATL-181 · Ofício parado sai do bloco da matéria nova

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

Plano da rodada 4 (automática, D-089). As escolhas marcadas **decidida pela esteira,
revisar** seguem a recomendação, sem parar para perguntar. Princípio: D-118 (o app guia
e nunca cria barreira). Implementa a D-110.

## 1. Problema

1. **Explicação esperando a Jane.** Hoje o Gregor não tem como saber que uma Explicação
   espera a nota: a tentativa chega sempre com `correct: null`, antes e depois da nota
   (D-100), e a nota não entra no snapshot. Um Ofício que só depende dessa nota fica no
   bloco 2 todo dia sem nada a fazer. Na simulação, com a Jane sem avaliar, 92% do
   tempo do bloco 2 ficou parado.
2. **Sem problemas novos.** Com os problemas inéditos gastos, a rodada de 5 não fecha e
   o Ofício continua em primeiro ("em andamento"). Na simulação, o C1 ocupou o bloco todo
   dia a partir do dia 3 e o C2, já aberto, nunca entrou.
3. **Ofício com outras provas por fazer.** Falta dizer o que acontece quando a
   Explicação ou os problemas esperam, mas ainda há Fluência, Compreensão conceitual ou
   Autonomia a provar.
4. **Onde a lista sai.** A tela e os avisos (ATL-192) precisam da lista de Ofícios
   aguardando, com o motivo. A `DaySession` não tem lugar para isso.
5. **Plano do dia gravado (D-099).** Quando a nota chega ou entram problemas novos, o
   plano do dia tem de mudar; hoje uma nota reprovada não muda nada no snapshot.
6. **Próximas histórias na mesma sessão.** ATL-182 (cartões novos no bloco 4), ATL-184
   (lista de itens do bloco 2) e ATL-185 (divisão pelo peso) mexem em `session.ts`. Esta
   história não faz o trabalho delas, mas não pode fechar o caminho.

**Pronto quando:** um Ofício sem nada que o aluno possa fazer nele hoje, por falta da
nota da Jane ou de problemas novos, sai do bloco 2 com motivo; o próximo pela ordem da
seção 4 entra no lugar; a sessão devolve a lista de aguardando; a nota ou os problemas
novos trazem o Ofício de volta como "em andamento"; revisão e reforço dele seguem
normais; há testes com os dois cenários da simulação; `docs/03-gregor.md` (seções 4 e
5) descreve a regra.

## 2. O que foi verificado

**1. Explicação esperando a Jane**

- 1.1 A tentativa de Explicação chega ao Gregor com `correct: null`, avaliada ou não:
  `packages/core/src/types.ts:95`; o banco converte em `correctOf`,
  `packages/db/src/queries/snapshot.ts:190`; a regra é a D-100.
- 1.2 O snapshot não lê `explanation_grades`: o lote de consultas tem matérias, Ofícios,
  pré-requisitos, itens, tentativas e provas, e só (`snapshot.ts:75-140`).
- 1.3 Nota aprovada vira prova `explicacao` na importação (`packages/db/src/import/grades.ts:167`);
  então o Ofício deixa de precisar da Explicação. Nota reprovada não grava prova e o
  aluno pode tentar de novo (comentário de `packages/db/src/schema/explanation_grades.ts:8-10`).
- 1.4 O banco já tem o conceito "aguardando a nota": `awaitingGrade: correct === null &&
  !log.viewedSolution` em `packages/db/src/queries/record-review.ts:211`, e "sem linha em
  `explanation_grades` e sem solução vista" em `pendingExplanations`,
  `packages/db/src/export-grades.ts:17-43`.
- 1.5 A nota passa a valer quando a importação rodou (`imports.ran_at`), não pelo
  `graded_at`: `packages/db/src/derive-memory.ts:43` e `:154-157` (`isUpTo(grade.importedAt, moment)`).

**2. Sem problemas novos**

- 2.1 `problemRound` já devolve `itemIds` vazio com o motivo "faltam problemas inéditos:
  …" quando não fecha a rodada, inclusive completando uma começada (D-100):
  `packages/core/src/planner/round.ts:85-93`. Devolve vazio também quando a dimensão não
  se aplica ou já foi provada (`round.ts:66-71`).
- 2.2 A prova de problemas só conta itens inéditos (`packages/core/src/mastery/proof.ts:86-102`):
  repetir problema não avança essa prova.
- 2.3 A sessão não usa `problemRound` hoje; só a rota da rodada usa
  (`packages/db/src/queries/round.ts:28-35`).
- 2.4 `round.ts:4` importa `plural` de `order.ts`. Se `order.ts` passar a chamar
  `problemRound`, vira import circular.

**3. Ofício com outras provas por fazer**

- 3.1 `notApplicable` só aceita `fluencia`, `problemas` e `explicacao`
  (`types.ts:27`): a Compreensão conceitual e a Autonomia sempre se aplicam.
- 3.2 Abrir os dependentes exige 2 dimensões, uma delas a conceitual
  (`packages/core/src/graph/unlock.ts:11-14`, `UNLOCK_MIN_DIMENSIONS = 2` em
  `packages/core/src/params.ts:8`).
- 3.3 Logo, um Ofício que só espera Explicação e problemas já provou a conceitual e a
  Autonomia: os dependentes dele estão abertos, e "o próximo Ofício" existe sempre que a
  Árvore tem um dependente. Fluência, conceitual e Autonomia podem ser praticadas
  repetindo itens (os critérios não pedem inédito: `proof.ts:46-83`).
- 3.4 Medido no seed (teste temporário com `newMaterialCandidates` e `problemRound` sobre
  `packages/core/test/fixtures/seed.json`, já apagado): os 5 candidatos do bloco 2 estão
  sem problemas inéditos, mas todos ainda têm Fluência ou conceitual a provar. Com a
  regra recomendada (1A/2A), nenhum sai do bloco 2, e a tabela do seed em
  `session.test.ts` não muda.

**4. Onde a lista sai**

- 4.1 `DaySession` tem `generatedAt`, `mode`, `blocks`, `reason` e `params`
  (`types.ts:187-193`). `SessionItem` é sempre algo a fazer, com minutos (`types.ts:165-173`),
  e o bloco 2 sai com `itemIds: []` (`types.ts:167`, `session.ts:226-239`).
- 4.2 A rota grava em `plan_items` só os itens dos blocos (`packages/db/src/queries/plans.ts:27-39`)
  e devolve a sessão refeita com a hora do plano gravado (`plans.ts:90`), que a rota
  repassa inteira (`apps/web/app/api/session/route.ts:15`). Campo novo na `DaySession`
  chega à tela sem coluna nova.
- 4.3 O teste da rota confere os blocos com `toMatchObject`, não a forma exata
  (`apps/web/app/api/session/route.test.ts:41-43`).

**5. Plano do dia gravado**

- 5.1 O hash é o snapshot inteiro menos a hora, mais o dia, o modo e os params
  (`plans.ts:21-24`). Qualquer mudança no snapshot grava plano novo.
- 5.2 Problemas novos mudam `memory` e, portanto, o hash. Nota aprovada muda `proofs`.
  Nota reprovada hoje não muda nada (1.2): o plano ficaria igual.

**6. Próximas histórias**

- 6.1 `planNewMaterial` filtra e ordena (`session.ts:93-123`); o ATL-185 vai trocar a
  repartição (`shareMinutes`, `session.ts:52-65`) e o ATL-184 vai preencher `itemIds`
  do bloco 2. A revisão começa pelos pré-requisitos do bloco 2 (`session.ts:189-194`).
- 6.2 Os gaps de conteúdo na importação são aviso, não recusa
  (`packages/db/src/import/check.ts:257-262`): pode existir Ofício sem item de alguma
  dimensão.

**Perguntas em aberto**

- Ofício sem item de Explicação cadastrado: com a regra abaixo, a Explicação conta como
  "dá para fazer" e o Ofício pode ficar no bloco 2 sem ter o que fazer. A importação já
  avisa (6.2). Fica para o ATL-184, que monta a lista de itens e vê a lista vazia
  (seção 4).

## 3. Opções

### Item 1: como o Gregor sabe que a Explicação espera a nota

- **1A (recomendada). `Attempt.awaitingGrade: boolean`.** O banco marca `true` na
  tentativa de Explicação sem solução vista e sem nota importada até `now` (mesma conta
  de 1.4 e 1.5); `false` em todo o resto. O Gregor decide a regra: a Explicação espera a
  nota quando a tentativa válida **mais recente** de Explicação do Ofício tem
  `awaitingGrade`. Muda: `types.ts`, `snapshot.ts` (lê `explanation_grades` com
  `imports.ran_at` no mesmo lote), o fixture exportado de novo, `makeAttempt` com
  `false`. Não muda: `correct` continua `null` (D-100), XP, ofensiva, provas. Risco
  baixo: campo novo obrigatório, o build aponta todo lugar que monta `Attempt`. Desfazer:
  tirar o campo e reexportar o fixture.
- **1B. `SkillState.pendingExplanation: boolean`**, calculado no banco. Mais curto para
  o Gregor, mas a regra "qual tentativa conta" passa a morar na consulta, fora do core, e
  a tela perde a data da espera ("esperando desde…", útil ao ATL-192). Risco baixo.
- **1C. Inferir só com o que existe** (`correct: null` e sem prova `explicacao`). Não
  distingue "sem nota" de "reprovada": a Explicação reprovada travaria o Ofício para
  sempre. Contraria a D-118.

Por que a mais recente: se a Jane reprovou a última, o aluno pode tentar de novo hoje;
uma tentativa antiga sem nota não deve prender o Ofício. O `grades:export` continua
mandando todas as pendentes à Jane.

### Item 2: quando o Ofício fica aguardando

- **2A (recomendada). Só quando não sobra nada que o aluno possa fazer nele hoje.** Uma
  dimensão que falta está **parada** em dois casos: Explicação, pela regra do item 1
  ("esperando a nota da Jane"); problemas, quando `problemRound` devolve `itemIds` vazio
  ("sem problemas novos", seguido do motivo da rodada, por exemplo "faltam problemas
  inéditos: 1 de transferência", para a Jane saber o que gerar). O Ofício fica
  **aguardando** quando todas as dimensões que se aplicam e faltam estão paradas. Se
  sobra uma que dá para fazer (Fluência, conceitual, Autonomia, ou a outra das duas),
  ele continua no bloco 2 e ganha no `reason` a linha da dimensão parada. Por que:
  com Fluência por fazer, tirar o Ofício do bloco 2 pararia o estudo dele sem motivo
  (D-118); manter um Ofício sem nada a fazer é o problema da simulação (D-110). Por 3.3,
  o Ofício aguardando sempre já abriu os dependentes. Risco baixo.
- **2B. Aguardando assim que a Explicação ou os problemas param.** Mais simples, mas tira
  do bloco 2 um Ofício com Fluência por fazer e atrasa o domínio dele sem ganho.

"Aguardando" **não é um estado** novo da Árvore (`SkillStatus`): é uma marca da sessão,
como "precisa revisar". O estado continua vindo só das provas (`status.ts`).

### Item 3: onde a lista sai

- **3A (recomendada). `DaySession.waiting: WaitingSkill[]`**, um por Ofício aguardando,
  na ordem da seção 4:

  ```ts
  type WaitCause = 'nota_da_jane' | 'sem_problemas';
  interface WaitingSkill { skillId: ULID; causes: WaitCause[]; reason: string[] }
  ```

  Por que fora dos blocos: não tem minutos nem é algo a fazer, e a tela e os avisos leem
  um lugar só. `causes` deixa o ATL-192 agrupar sem ler texto ("3 Explicações esperando
  a Jane"). Não precisa de coluna nem migration (4.2). Lista vazia quando ninguém
  aguarda. Risco baixo. Desfazer: tirar o campo.
- **3B. Campo dentro do bloco 2.** Deixa `SessionBlock` diferente só num bloco.
- **3C. Item de 0 minuto no bloco 2.** Quebra `skipped = items.length === 0`
  (`session.ts:43`) e grava o aguardando em `plan_items` como se fosse estudo.

Quando todos os candidatos aguardam: o bloco 2 é pulado com o motivo
"nenhum Ofício para estudar: N aguardando", em vez de "nenhum Ofício disponível nem em
andamento" (que continua para quando não há candidato). Os blocos 1, 3 e 4 seguem
normais. **Decidida pela esteira, revisar** (ver "Pergunta para o Márcio").

### Item 4: plano do dia gravado (D-099)

- **4A (recomendada). Nada muda na rota.** Com 1A, a chegada da nota, aprovada ou
  reprovada, troca `awaitingGrade` e o hash (5.1); problemas novos já trocam `memory`.
  A rota grava plano novo sozinha e o Ofício volta como "em andamento", porque só deixou
  de ser filtrado. `waiting` vem na sessão refeita (4.2). Risco baixo.
- **4B. Tirar a nota do hash.** Manteria o plano velho até o dia seguinte com o Ofício
  já liberado. Contraria o critério "quando a nota chega, volta".

### Item 5: onde a regra mora no código

- **5A (recomendada). Arquivo novo `planner/waiting.ts`**, usado por `planNewMaterial`
  em `session.ts`: separa os candidatos em aguardando e prontos antes de ordenar. Duas
  funções: uma por dimensão (qual dimensão está parada e por quê) e uma por Ofício
  (aguardando ou não). A por dimensão é a que o ATL-184 vai usar para pular a Explicação
  e os problemas parados na lista de itens. `newMaterialCandidates` (`order.ts:51`) não
  muda, para não criar o import circular de 2.4.
- **5B. Filtrar dentro de `newMaterialCandidates`.** Cria o ciclo `order` → `round` →
  `order` e mistura "quem concorre" com "quem tem o que fazer hoje".

### Item 6: subtarefas e commits

- **6A (recomendada). Dois commits, como as subtarefas.** O ATL-195 leva a regra, o
  contrato, o snapshot e os testes de unidade da regra (o commit precisa provar o que
  faz e passar em `pnpm test`). O ATL-196 leva só os cenários da simulação.
- **6B. Um commit só.** Junta trabalho de modelos diferentes (Opus e Sonnet) e deixa o
  commit grande demais para revisar.

## 4. O que não fazer

- **Estado novo na Árvore** para "aguardando": mudaria `skillStatus`, a Árvore e as
  telas, e o estado deixaria de vir só das provas.
- **Ler `correct: null` como "sem nota"** (1C): a Explicação reprovada travaria.
- **Marcar a espera por tempo** (ex.: Explicação sem nota há 3 dias): sem base, e a
  regra 2A já tira do bloco o que não tem o que fazer.
- **Dar o tempo do bloco 2 ao reforço ou aos cartões** quando todos aguardam: a seção 5
  diz que o tempo de bloco pulado não é redistribuído; mudar isso é outra decisão.
- **Terceiro caso "sem exercícios"** (dimensão sem nenhum item): não está na D-110, a
  importação já avisa (6.2) e mudaria dezenas de testes da sessão que montam Ofício sem
  item. O ATL-184 vê a lista de itens vazia e é o lugar certo; `WaitCause` aceita um
  valor novo sem quebrar ninguém.
- **Começar outra rodada de problemas com itens já vistos:** a prova só aceita inéditos
  (2.2).
- **Preencher `itemIds` do bloco 2, repartir pelo peso ou pôr cartão novo:** são o
  ATL-184, o ATL-185 e o ATL-182.

## 5. Recomendado

1A, 2A, 3A, 4A, 5A e 6A, todas **decididas pela esteira, revisar**. Juntas, cumprem a
D-110 sem criar barreira (D-118): o Ofício só sai do bloco quando não tem nada a fazer
nele, sai com motivo, volta sozinho, e a regra fica no Gregor, não na consulta nem na
tela. Decisão nova: **D-119** (contrato `Attempt.awaitingGrade` e `DaySession.waiting`,
além da D-081; regra do aguardando), e a D-110 ganha "implementada no ATL-195 (D-119)".

**Subtarefas, em ordem:**

1. **ATL-195 · [Gregor] Estado "aguardando" e troca do Ofício no bloco 2.** Contrato
   (`Attempt.awaitingGrade`, `WaitCause`, `WaitingSkill`, `DaySession.waiting`);
   `planner/waiting.ts`; `planNewMaterial` separa aguardando e prontos; motivo do bloco 2
   pulado quando todos aguardam; linha da dimensão parada no `reason` do Ofício que
   fica; `snapshot.ts` marca `awaitingGrade`; fixture reexportado; testes de unidade.
   Por quê: é a regra e o contrato que o resto usa. Modelo: Opus. Depende de: nada
   (ATL-32 e ATL-34 já estão na branch).
2. **ATL-196 · [Testes] Cenários da simulação: Jane nunca avalia e problemas
   esgotados.** Snapshots montados com os builders, em datas fixas, imitando a simulação
   (duas matérias, Ofícios em cadeia). (a) Problemas esgotados no C1 com o C2 aberto: o
   C2 entra no bloco 2 e o C1 está em `waiting` com "sem problemas novos". (b) Jane nunca
   avalia: dia a dia, um laço curto que monta a sessão, responde um item do Ofício do
   bloco 2 e soma a tentativa; enquanto existe outro Ofício disponível, o bloco 2 nunca
   fica vazio e `streak` não zera. (c) Todos aguardando: bloco 2 pulado com o motivo,
   `waiting` completo, blocos 1, 3 e 4 normais. (d) A nota chega (reprovada e aprovada) e
   os problemas novos chegam: o C1 volta como "em andamento" ou sai Dominado. O "quem
   segue o app nunca perde a ofensiva" até o fim das 6 semanas depende dos cartões novos
   e fica no ATL-198, que reaproveita o cenário (b). Modelo: Sonnet. Depende de: ATL-195.

## 6. Impacto em docs e testes

**Docs (no commit do ATL-195):**

- `docs/03-gregor.md`, "Entrada e saída": `Attempt.awaitingGrade`, `WaitCause`,
  `WaitingSkill`, `DaySession.waiting`.
- `docs/03-gregor.md`, seção 4: candidatos do bloco 2 sem os aguardando; o próximo entra
  no lugar; revisão prioriza só os pré-requisitos dos que ficaram.
- `docs/03-gregor.md`, seção 5: regra do aguardando (2A), lista `waiting`, caso de borda
  "todos aguardando", volta pela nota ou pelos problemas novos, revisão e reforço
  normais.
- `docs/01-arquitetura.md`, resumo do `StateSnapshot` e da `DaySession`.
- `docs/04-dados.md`: o snapshot marca `awaitingGrade` pela nota importada até `now`.
- `docs/07-glossario.md`: verbete "Aguardando".
- `docs/06-decisoes.md`: D-119 e a nota na D-110.
- `.claude/skills/atelie-gregor/SKILL.md`: só assinaturas; `planSession` não muda de
  assinatura, então nada muda.

**Testes que mudam:** `packages/core/src/testing/builders.ts` (`makeAttempt` com
`awaitingGrade: false`); `packages/core/src/fixture.test.ts` (campo novo no esquema do
fixture); `packages/core/test/fixtures/seed.json` (reexportado com
`pnpm db:export-fixture`); testes que montam `Attempt` à mão
(`explanation.test.ts`, `xp.test.ts`, `session-learn.test.ts`, `snapshot.test.ts`,
`seed.test.ts`); asserções de `reason` do bloco 2 em `session-learn.test.ts` (e em
`session.test.ts`, se alguma conferir o motivo) onde o Ofício tem problemas que se aplicam e nenhum problema
cadastrado (ganham a linha "Resolução de problemas: sem problemas novos").

**Testes que faltam:**

- ATL-195, core: Explicação sem nota com o resto provado → aguardando, próximo entra;
  sem problemas inéditos com o resto provado → aguardando; os dois juntos → duas causas;
  Fluência por fazer com a Explicação parada → fica no bloco 2 com a linha no `reason`;
  Explicação reprovada (mais recente sem `awaitingGrade`) → volta; tentativa antiga sem
  nota e a mais recente reprovada → não aguarda; solução vista não aguarda; todos
  aguardando → bloco 2 pulado com motivo; revisão e reforço do aguardando continuam;
  `waiting` vazio no seed; mesma entrada, mesma saída.
- ATL-195, db: `snapshot.test.ts` marca `awaitingGrade` em tentativa sem nota, não marca
  com nota importada até `now`, marca com nota importada depois de `now`, não marca com
  solução vista nem em outra dimensão.
- ATL-196: os cenários da seção 5.

## Pergunta para o Márcio

Não trava a esteira; a recomendação vale até ele responder.

- **Quando todos os Ofícios abertos estão aguardando**, o bloco 2 fica pulado e a sessão
  mostra os aguardando com o motivo (o mesmo que hoje acontece quando não há Ofício). As
  outras opções seriam usar esse tempo para praticar à vontade um Ofício aguardando (só
  dá os pontos do acerto, sem prova nova) ou dar o tempo ao reforço e aos cartões.
  Recomendação: pular, porque praticar sem prova possível é o "parado" da simulação, e
  os cartões novos (ATL-182) e os avisos (ATL-192) cobrem esse dia.

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: pode seguir, com as correções abaixo, que valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| A 2A restringe o texto da D-110 (aguardando só quando nada mais dá para fazer) | importante | Mantida a 2A, porque é o que a D-110 quer resolver ("ocupava o tempo todo dia") e a D-118 proíbe parar o estudo de um Ofício que ainda tem prova possível. A D-119 diz "refina a D-110" e "decidida pela esteira, revisar". Vai para o Márcio conferir no resumo da rodada, junto com a pergunta do bloco 2 todo aguardando (vale a recomendação: pular o bloco com o motivo). Os avisos do ATL-192 contam as Explicações esperando nota pelo mesmo critério do `grades:export`, não pelo `waiting` |
| "Tentativa mais recente" ambígua com solução vista | importante | Vale a tentativa de Explicação **mais recente sem solução vista** do Ofício. Teste com duas tentativas: a primeira enviada sem nota, a segunda com solução vista: o Ofício continua aguardando |
| Critério "quem segue o app não perde a ofensiva" sem dono | importante | Fica no ATL-198 (cartões novos), que reaproveita o cenário (b) do ATL-196 |
| Falta teste de que a nota reprovada troca o plano gravado (D-099) | importante | Novo teste em `packages/db` (`plans.test.ts` ou o arquivo de testes da sessão do dia): plano do dia com o Ofício em `waiting`, importar nota reprovada, `getDaySession` no mesmo dia: `planId` novo, Ofício volta ao bloco 2, `waiting` vazio |
| Dimensão sem nenhum item cadastrado (ex.: Explicação) prende o Ofício no bloco 2 | importante | Limite conhecido, escrito no "Pronto quando". Nos problemas, "sem nenhum" e "esgotados" dão a mesma causa `sem_problemas`. A causa `sem_exercicios` (dimensão sem item ativo) e a Fluência com menos itens distintos que o mínimo do ATL-183 ficam para o ATL-184, que usa a função por dimensão deste ticket |
| Regra não diz se filtra tentativas por `now` | menor | Usa todas as tentativas do snapshot, sem filtrar por `now`, como `triedSkillIds` e `problemRound` (a tentativa pode vir até 60 s à frente). Teste com a Explicação pendente 30 s depois de `now` |
| `WaitingSkill` sem data | menor | Ganha `since: ISODate \| null`: a hora da tentativa pendente; `null` quando a única causa é `sem_problemas` |
| Função por dimensão sem assinatura | menor | Fixada: `stalledDimensions(skill, state)` devolve `Partial<Record<ProofKind, { cause: WaitCause; reason: string[] }>>`. `waiting` sai na ordem de `orderNewMaterial` aplicada só aos aguardando |
| Testes que faltam no ATL-195 | menor | Acrescentados: rodada começada com 2 de 5 e inéditos suficientes não aguarda (D-100); rodada de 5 terminada sem a prova e sem inéditos aguarda; Ofício aguardando não dá prioridade de pré-requisito na revisão; usuário novo e o caso sem nada (sem tentativa, sem item, Árvore vazia) com `waiting` vazio |
| Cenário (b) do ATL-196 não diz qual item responder | menor | O laço responde "o primeiro item, por ID, de uma dimensão que falta e não está parada". O ATL-184 troca essa escolha pela lista dele |
| Skill atelie-gregor e D-100 | menor | A skill ganha uma linha na "Sessão do dia" (aguardando, D-119, hipótese sem C-xx). A D-119 diz também "completa a D-100" e que `Attempt.awaitingGrade` tem o sentido do `ReviewOutcome.awaitingGrade` mais a nota importada até `now` |
