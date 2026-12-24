# ATL-27 · Rotas da API

Estado: em revisão (rodada automática, D-089); o Márcio ainda não leu

As escolhas abaixo são da esteira: **decididas pela esteira, revisar**. Só backend: nenhuma
tela muda.

## 1. Problema

O Gregor já decide tudo, mas nada liga o banco e o Gregor às telas. Hoje só existe
`/api/settings`, e só com a paleta.

1. **Leitura (ATL-83):** faltam Ofícios, itens, resumo de XP e ofensiva, e o fuso em
   `settings`. Todo erro vira 500 `banco_indisponivel`, mesmo quando é defeito nosso.
2. **Importação (ATL-84):** só pelo comando. Reimportar trocando o tipo de um item muda o XP já
   ganho.
3. **Sessão (ATL-81):** ninguém grava o plano. `learnMinutes` não tem coluna e o tipo de
   `params_json` não aceita as listas do Gregor.
4. **Resposta (ATL-82):** ninguém grava tentativa. O envio repetido não pode duplicar, porque
   `review_logs` não se apaga.
5. **Explicação sem nota:** `correct` é obrigatório no banco, mas quem avalia é a Jane, depois.
6. **Rodada de 5 problemas:** se o app fecha no meio, chamar de novo dá outros 5.

**Pronto quando:** as rotas respondem com o seed, recusam entrada errada no formato único, e uma
tentativa grava log, revisão e prova de uma vez, sem duplicar no reenvio.

## 2. O que foi verificado

- 1.1 O snapshot já traz o que `mastery`, `skillStatus`, `needsReview`, `totalXp`, `level` e
  `streak` pedem (`packages/db/src/queries/snapshot.ts`).
- 1.2 "Vencido" é por dia, sem o que foi acertado hoje e sem matéria arquivada. A regra está em
  `buildQueues` (`packages/core/src/planner/queue.ts`), que o `core` não exporta.
- 1.3 Medido com um script: a causa do erro diz de onde ele veio. Rede: `TypeError` "fetch
  failed". Arquivo que não abre: `ConnectionFailed`, sem código. Conexão fechada: `LibsqlError`
  `CLIENT_CLOSED`. Tabela que falta: `SQLITE_ERROR`. O Drizzle guarda a causa em `cause`.
- 2.1 `runImport` já confere e grava tudo ou nada (`packages/db/src/import/run.ts`), e já troca
  `kind` e `dimension` no reenvio.
- 2.2 O ticket manda gravar o `.md` em `data/acervo/`. A D-036 e a D-063 são posteriores: o texto
  vai em `materials.body`, porque o disco da hospedagem não guarda nada.
- 2.3 A importação de **notas** responde "ainda não implementada" (`run.ts`), e não há ticket.
- 3.1 Sem `rng`, a mesma entrada dá a mesma sessão (`planner/session.ts`). Medido no seed: 8 h e
  meia depois, com o mesmo estado, a sessão só muda em `generatedAt`.
- 3.2 `plan_items` também não guarda o motivo do bloco não pulado, nem o motivo geral.
- 3.3 O snapshot traz `now`: o hash dele muda a cada chamada.
- 4.1 O padrão do repositório para "gravar só se nada mudou" é `db.batch` com uma linha de guarda
  que viola um CHECK (`packages/db/src/rebuild-memory.ts`, D-091).
- 4.2 O contrato pede o ULID do app como `review_logs.id`; repetição igual devolve o resultado,
  e a diferente é recusada (`docs/01-arquitetura.md`, D-076).
- 4.3 `evaluateProofs` pode apontar tentativa antiga. Pela D-091, prova que faltava só entra
  depois de o Márcio conferir a lista.
- 5.1 A Autonomia aceita qualquer exercício certo, inclusive de Explicação (`mastery/proof.ts`).
  Com `correct = 1`, um texto que ninguém leu daria a Autonomia e 10 XP.
- 5.2 Com `correct = 0`, o texto vira erro recente: baixa a confiança, entra no reforço e recebe
  nota 1 no FSRS (`snapshot.ts`, `queue.ts`, `memory/review.ts`).
- 5.3 No seed há 2 tentativas de Explicação, gravadas como certas, num item só.
- 6.1 `problemRound` escolhe os inéditos de menor ID em cada categoria; o sorteio só muda a ordem
  (`planner/round.ts`).
- 6.2 A prova exige só o mesmo `round_id`, 5 inéditos e a composição 2, 2 e 1
  (`mastery/proof.ts`). Não exige que sejam os 5 sorteados no começo.

**Em aberto:** o limite de tamanho de envio da Vercel. A documentação não abre nesta sessão.
Conferir no ATL-29.

## 3. Opções

### Item 1: leitura

- **1A (recomendada):**
  - `GET /api/skills?subject=`: matérias e Ofícios com domínio, estado, motivos e provas. Sem
    paginação, porque a Árvore desenha todos.
  - `GET /api/items?skill=&kind=&due=&limit=&cursor=`: 50 por página, no máximo 100, por ID. Com
    `due=true`, a ordem é a do Gregor (mais atrasados antes): devolve os primeiros e o `total`,
    sem cursor, porque a lista encolhe a cada resposta. O `core` passa a exportar `dueItems`.
    A resposta e a explicação vão junto: o cartão e a aberta precisam delas antes da nota.
  - `GET /api/progress`: XP, nível e ofensiva.
  - `GET/PUT /api/settings`: `tema` e `fuso_horario`, um ou os dois. O seletor de paleta segue igual.
  - Erros: 503 `banco_indisponivel` só para conexão; o resto é 500 `erro_interno`.
  - **Só mesma origem:** gravação com `Sec-Fetch-Site` de outro site é recusada (403). Sem o
    cabeçalho (`curl`), passa. O login é do ATL-85.
  - Risco baixo.
- **1B:** refazer a regra de vencido em SQL. Duas regras para manter iguais.

### Item 2: importação

- **2A (recomendada):** `POST /api/import` com um arquivo.
  - `.json`: a mesma importação do comando. Recusa 422, com a lista de erros e avisos dentro de
    `error`.
  - `.md`: texto no banco. O mesmo nome com o mesmo texto não muda nada; citado antes sem texto,
    é preenchido; com texto diferente, recusa 409. A condição vai no próprio `INSERT`.
  - Limite de 4 MB (hipótese), 413 acima disso. Outra extensão, 415.
  - **Troca de tipo:** a importação (rota e comando) recusa mudar o `kind`, ou entrar ou sair de
    `explicacao`, em item com tentativa. O caminho é criar outro item. Uma guarda no lote cobre
    a tentativa que chega no meio.
  - Risco baixo: a recusa só atinge item já respondido.
- **2B:** só avisar. O XP mudaria mesmo assim.

### Item 3: sessão

- **3A (recomendada):** sem coluna nova e sem migration.
  - `state_hash` = SHA-256 do snapshot com o **dia** no lugar da hora, mais modo e parâmetros.
  - Já existe plano com esse hash: a rota não grava outro. Ela refaz a sessão com o
    `generated_at` gravado, que sai igual, com `learnMinutes` e motivos.
  - Resposta: a `DaySession` mais `planId`, que a tela usa como `session_id`.
  - `params_json` passa a usar `ParamValue` do `core`: só tipo.
  - Risco baixo. Custo: relendo só a tabela, um plano antigo traz a leitura apenas na frase do motivo.
- **3B:** coluna `learn_minutes`. Migration para um dado que ninguém lê, e os motivos seguiriam
  de fora.
- **3C:** gravar um plano a cada GET. Recarregar o Painel encheria o histórico de cópias.

### Item 4: resposta

- **4A (recomendada):** `recordReview` no `db`, chamado por `POST /api/review`.
  - **Entrada:** `id`, `item_id`, `mode`, `answer_ms`, `viewed_solution`, `timed` e, conforme o
    item, `choices`, `correct`, `grade`, `response`, `followup_answer`, `reasoning`, `round_id`,
    `session_id`. Campo que não serve ao tipo do item é recusado.
  - **Quem corrige:** com alternativas, o servidor, pelo índice marcado. No cartão, `choices` é a
    lista das tentativas, e `attempt` sai dela. Na aberta e no cartão dissertativo, o Márcio
    compara com a referência e manda `correct`. Na Explicação, ninguém (item 5).
  - **Recusas:** cartão sem nota, Explicação sem os dois textos (salvo solução vista), `round_id`
    fora de item de problemas, item inexistente (404) ou arquivado (409).
  - **Gravação:** um lote com log, `memory_states` e `proofs`. A guarda confere que o Ofício não
    ganhou tentativa nem nota desde a leitura; se ganhou, refaz a conta, até 3 vezes, e depois
    responde 409.
  - **Reenvio:** mesmo `id` e mesmos dados devolvem o resultado sem gravar; dados diferentes, 409
    `tentativa_diferente`.
  - **Provas:** grava só as que **esta** tentativa completou (4.3).
  - **Resposta:** `proofsEarned`, `unlocked`, `dominated`, `xpGained`, `nextDueAt`, `streak` e
    `awaitingGrade`. Sai de uma função que lê o estado gravado, a mesma no envio e no reenvio.
  - Risco médio: é a porta de tudo.
- **4B:** transação aberta da leitura à gravação. Foge do padrão da D-091.
- **4C:** a tela diz se a alternativa está certa. Um defeito da tela viraria histórico errado.

### Item 5: Explicação sem nota

- **5A (recomendada):** gravar `correct = 0` e **nunca ler esse valor como erro**. No Gregor,
  `correct` da Explicação vira `null` ("o app não corrige"): não é acerto nem erro.
  - Antes da nota: 0 XP, sem erro recente, sem revisão agendada, sem Autonomia. O dia conta para
    a ofensiva.
  - Aprovada: só os 40 XP da prova. Reprovada: a dimensão segue faltando, sem penalidade.
  - Muda `Attempt` e `ReviewHistoryEntry`, `gradeOf`, a fila, o snapshot e o `derive-memory`.
  - O seed perde 20 XP (1.285 para 1.265) e um cartão de revisão. Não há tentativa real gravada
    por rota, porque ela ainda não existe.
  - Risco médio (mexe no Gregor). Dá para mudar depois sem tocar no histórico.
- **5B:** `correct = 1`. Daria XP e Autonomia por texto que ninguém leu.
- **5C:** `correct = 0` lido como erro. Puniria a cada explicação enviada.
- **5D:** coluna aceitar nulo. Recriar no SQLite a tabela que nunca deve mudar.

### Item 6: rodada de 5 problemas

- **6A (recomendada):** retomar sem guardar nada. `Attempt` ganha `roundId`, e `problemRound`
  passa a olhar a rodada aberta: a mais recente do Ofício, com menos de 5 respostas e nenhuma
  solução vista. Ele completa só as categorias que faltam. Como escolhe sempre o menor ID,
  saem os mesmos problemas que faltavam, salvo se um deles foi respondido fora da rodada ou se
  entrou conteúdo novo. Mesmo aí, a prova vale (6.2).
  - Rota nova `GET /api/round?skill=`: `roundId`, os itens que faltam, quantos já foram
    respondidos e o motivo. Rodada nova ganha o ULID ali e só existe no banco na 1ª resposta.
  - Risco baixo.
- **6B:** tabela de rodadas. Migration para um dado que se refaz do histórico.
- **6C:** guardar no navegador. Perde ao trocar do PC para o celular.

## 4. O que não fazer

- Tela, componente ou texto de botão: pedido do Márcio.
- Login: é o ATL-85. Até lá as rotas só servem no PC.
- Importação das notas da Jane: a rota devolve a recusa clara. **Sem ela, a prova Explicação não
  sai pelo app.** Falta criar o ticket.
- Marcar bloco como feito (`done_at`) e evento do Google: Planejar.
- Gravar o `.md` em `data/acervo/` (2.2).
- Alterar `review_logs`, guardar XP em tabela ou criar migration.

## 5. Recomendado

1A, 2A, 3A, 4A, 5A e 6A. Mantêm o histórico intocado, uma regra só no Gregor e nenhuma mudança de
banco. Nenhuma subtarefa fica de fora; nenhuma dependência nova.

Um commit cada, nesta ordem:

| Subtarefa | O que faz | Pacotes | Modelo | Depende de |
|---|---|---|---|---|
| ATL-83 | Item 1; formato de erro, mesma origem e banco de teste com o seed para as rotas | web, db, core (`dueItems`) | Sonnet | |
| ATL-84 | Item 2; a guarda do `rebuild-memory.ts` vira função comum | web, db | Sonnet | ATL-83 |
| ATL-81 | Item 3 | web, db | Sonnet | ATL-84 (a guarda) |
| ATL-82 | Itens 4, 5 e 6 | core, db, web | Opus | ATL-81 |

## 6. Impacto em docs e testes

- **Decisões novas** (a partir da D-097, uma por subtarefa, no commit que implementa).
- **Docs:** `01-arquitetura.md` (rotas e reenvio), `03-gregor.md` (Explicação sem nota, rodada
  retomada, tipos), `04-dados.md` (`correct` da Explicação, `state_hash`, `body` do `.md`),
  `09-schema-importacao.md` (recusa 26) e a skill `atelie-web` (rotas novas).
- **Testes que mudam:** o de `/api/settings` (500 vira 503 com a conexão fechada), o do XP do seed
  (1.265: nível 5, 265 no nível, 235 para o próximo) e o fixture, refeito com
  `pnpm db:export-fixture`.
- **Testes novos, com o seed:**
  - ATL-83: cada rota, entrada recusada, paginação, `due` igual à fila do Gregor, 503 e 500.
  - ATL-84: exemplo do doc, inválido sem gravar, `.md` nos quatro casos, tamanho, extensão, troca
    de tipo com e sem tentativa.
  - ATL-81: 4 blocos com motivo, plano gravado, segunda chamada igual e sem plano novo, plano
    novo depois de uma tentativa e no dia seguinte.
  - ATL-82: acerto, erro, solução vista, cartão em cada tentativa, esgotado e dissertativo; prova
    completada por erro; Explicação pendente em XP, confiança, fila, FSRS e Autonomia; reenvio
    igual e diferente; dois envios juntos; falha no meio não grava nada; o `memory:rebuild`
    depois da rota não muda nada; rodada interrompida em cada ponto.
