# ATL-186 · Armadilhas no conteúdo: a Jane escreve, o banco guarda e a importação aceita (D-113)

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**, salvo a
pergunta da seção 5.

## 1. Problema
1. O banco não tem onde guardar a armadilha: o item não sabe de que exercício ela é, nem qual
   alternativa errada parece certa.
2. A importação não aceita armadilha e não recusa armadilha sem origem, de outro Ofício ou de
   item que não vai ao reforço.
3. Nada diz quantas armadilhas por exercício, nem quais exercícios recebem.
4. O Gregor (ATL-187) precisa saber quais armadilhas cada exercício tem, sem que a armadilha
   entre hoje como cartão novo, vencido, erro do reforço, prova ou XP de exercício.
5. A skill `atelie-conteudo` não pede nem ensina a escrever armadilhas.

**Pronto quando:** migration 0001 reversível com FK e CHECK; `docs/04`, `docs/09` e o glossário
descrevem a armadilha; a importação aceita, recusa com as recusas 28 e 29 e reimporta sem
duplicar; o snapshot entrega `traps` e tira a armadilha de `memory`; a skill gera uma
armadilha por exercício com exemplo que passa no `import:validate`; `pnpm test` verde.

## 2. O que foi verificado
- 1.1 `items` tem `kind`, `options_json`, `answer` em texto e `explanation >= 20`
  (`packages/db/src/schema/items.ts:26-30`, `:66`); cartão nunca tem `dimension`
  (`items.ts:72-73`, D-037, D-057). Só a 0000 existe (`drizzle/meta/_journal.json`); a D-063
  diz que coluna nova vira a 0001, e o down é escrito à mão (D-064, `src/migrate.test.ts:15-19`).
- 1.2 **Medido** numa cópia em `/tmp`: `drizzle-kit generate` com duas colunas e dois CHECK
  recria `items` (`CREATE __new_items`, `DROP TABLE items`) e o `INSERT` copia colunas que
  ainda não existem; rodado sobre a 0000, falha com `no such column: trap_of`. Recriar `items`
  com FKs ligadas é o caminho de perda de dado da skill `atelie-dados`.
- 1.3 **Medido** com o `@libsql/client` do repositório em `:memory:`: `ALTER TABLE items ADD
  COLUMN trap_of text REFERENCES items(id) ON DELETE CASCADE CHECK (...)` e `ADD COLUMN
  trap_lure integer CHECK (...)` funcionam e recusam origem inexistente, alternativa que engana
  igual à certa, campo sem o par, armadilha em ME e em cartão dissertativo. Sem gatilho, a
  armadilha de outro Ofício passa; com `CREATE TRIGGER ... BEFORE INSERT` ela e a armadilha de
  armadilha são recusadas, e o upsert válido passa. Down: `DROP TRIGGER` e `DROP COLUMN
  trap_lure` antes de `trap_of` funcionam.
- 2.1 Zod do item: `schema.ts:179-204`, combinações em `checkItemFields` (`schema.ts:209-272`);
  recusas 24 a 26 contra o banco em `validate.ts:134-158`; campos imutáveis depois de
  respondido em `changedExamFields` (`validate.ts:20-29`, D-098). Última recusa: 27
  (`docs/09-schema-importacao.md:225-227`).
- 2.2 Upsert do item em `run.ts:286-325`, num `db.batch` só (`run.ts:393`, D-066); itens
  gravados na ordem do arquivo. FK no SQLite é conferida na hora: armadilha antes da origem
  falharia.
- 2.3 Limite de 3 a 60 itens por Ofício conta todos os itens (`check.ts:44-49`, `:144`, `:228`).
  Exemplos do `docs/09` são testados como dados (`import/fixtures.ts`, `schema.test.ts:64-73`).
- 3.1 O reforço traz exercícios errados; cartão e Explicação nunca são erro
  (`queries/snapshot.ts:175-183`, D-100). Um Ofício completo tem uns 22 exercícios e 8 a 15
  cartões (`SKILL.md:278-283`); o teto do arquivo é 6 Ofícios para a conferência caber em uns
  15 min (D-070).
- 4.1 O Gregor recebe `memory` com todo item ativo (`snapshot.ts:108-120`; `MemoryItem` em
  `packages/core/src/types.ts:72-81`). Cartão com `card: null` vira cartão novo
  (`planner/new-cards.ts:105-106`), e tentativa de cartão conta no limite do dia
  (`new-cards.ts:26`, `:45`). Prova ignora cartão (`mastery/proof.ts:142`). XP de cartão vem da
  tentativa (7/5/3), não dos 10 do exercício (`docs/03-gregor.md`, seção 7).
- 4.2 `StateSnapshot` em `types.ts:107-114`; o builder dos testes do core monta `memory: []`
  (`testing/builders.ts:102`); o `seed.json` sai do snapshot (`export-fixture.ts:26`).
- 4.3 `/api/items` lista cartões por `kind` (`queries/items.ts:12-27`): sem campo novo, a tela
  mostraria a armadilha como cartão comum.
- 5.1 A skill tem cópia própria do `docs/09` (`references/schema-importacao.md`), que já
  diverge numa linha (mínimo de Fluência, D-121).

## 3. Opções
**1A (recomendada). Armadilha é um item:** cartão de alternativas com duas colunas novas,
`trap_of` (FK → `items.id`, `ON DELETE CASCADE`) e `trap_lure` (índice 0–3 da alternativa que
engana). CHECK: `trap_of` só em `kind = 'cartao'` com `options_json`; `trap_lure` existe se e
só se `trap_of` existe, entre 0 e 3 e diferente da certa. A explicação de por que engana é a
`explanation` que já existe (obrigatória, ≥ 20). Dois gatilhos (`BEFORE INSERT` e `BEFORE
UPDATE OF trap_of, skill_id`) recusam origem de outro Ofício, cartão ou Explicação. Migration
`0001_armadilhas` escrita só com `ADD COLUMN` e `CREATE TRIGGER` (o `db:generate` gera o
snapshot e o journal; o SQL dele é trocado, porque recria a tabela, 1.2). Down: arquiva as
armadilhas (`archived_at`, para não virarem cartões comuns com o histórico guardado), apaga os
gatilhos e as colunas. Não muda: `review_logs`, provas, rebuild. Risco médio: o drizzle não
conhece gatilho, e uma recriação futura de `items` o perderia; um teste de constraint pega.
Desfaz com o down.
**1B. Igual, sem gatilhos:** "mesmo Ofício" só na importação, a única porta (skill
`atelie-dados`). Mais simples, mas o banco aceitaria armadilha de outro Ofício. Risco baixo.
**1C. Tabela `traps` à parte:** `review_logs.item_id` aponta para `items`; a tentativa na
armadilha precisaria de coluna nova ou FK nula no log append-only. Risco alto.

**2A (recomendada).** O banco e a importação aceitam de 0 a 3 armadilhas por exercício; a
skill gera **uma** por exercício que pode ir ao reforço (ME ou aberta, menos a Explicação) e
uma segunda quando o exercício tem dois equívocos comuns. A terceira vitória da fixação pode
vir de outro exercício do mesmo Ofício e dimensão (ATL-187). Armadilhas não contam no limite de
3 a 60 itens (recusa 8) nem nos mínimos. **2B.** Três por exercício: uma por acerto da fixação;
triplica o volume (uns 66 itens a mais por Ofício) e estoura o 60.

**3A (recomendada). Importação:** JSON com `trap_of` e `trap_lure` no item, gravados como
`trap_of`/`trap_lure`. **Recusa 28** (no item, `schema.ts`): `trap_lure` sem `trap_of` ou o
contrário, armadilha que não é cartão com `options`, `trap_lure` fora de 0–3 ou igual a
`answer`. **Recusa 29** (arquivo e banco): origem que não existe no arquivo nem no banco, de
outro Ofício, que é cartão ou Explicação (ou deixaria de ser exercício nesta importação), e
mais de 3 armadilhas ativas para a mesma origem. `trap_of` entra na recusa 26 (item já
respondido não muda de origem nem vira ou deixa de ser armadilha, D-098). Upsert por ID como
os campos das provas (campo ausente vira nulo); a gravação põe as armadilhas depois dos outros
itens do lote. Aviso por Ofício: "N de M exercícios sem armadilha (o Gregor usa outro
exercício no lugar)". Conteúdo antigo, sem os campos, continua válido. **3B.** Recusar
exercício sem armadilha: quebra o conteúdo já importado.

**4A (recomendada). Contrato do snapshot:** `memory` deixa de trazer armadilhas (filtro
`trap_of IS NULL`), então nada muda na sessão até o ATL-187; `StateSnapshot` ganha
`traps: TrapItem[]`, com `TrapItem = { itemId, skillId, trapOf }` (só as não arquivadas, em
ordem de `itemId`). As tentativas na armadilha continuam em `attempts` (`kind: 'cartao'`),
para ofensiva e XP. `/api/items` devolve `trapOf`. **4B.** `trapOf` em `MemoryItem`: cada
regra atual do Gregor teria de filtrar a armadilha, e até o ATL-187 ela apareceria como cartão
novo.

**5A (recomendada).** A skill ganha a seção "Armadilhas": a alternativa que engana é o
equívoco real do exercício de origem; enunciado próprio (não copia o da origem); alternativas
de tamanho parecido e certa em posição variada (D-070); `explanation` diz por que a que engana
parece certa e por que está errada. Exemplo genérico (sem conteúdo real) igual ao do `docs/09`,
e a cópia `references/` volta a ser igual ao `docs/09`.

**6A.** Só banco local; nada de banco na nuvem (D-036 fica com o Márcio).

## 4. O que não fazer
- Usar a tabela gerada pelo `drizzle-kit` (1.2): falha e recria `items`.
- Armadilha como ME: daria os 10 XP, a Autonomia e entraria como erro no reforço.
- Coluna nova para "por que engana": a `explanation` já é obrigatória e diz isso (`docs/09`).
- Índice em `trap_of`: nenhuma consulta filtra por ele (o snapshot lê tudo; a importação lê
  pelos Ofícios do arquivo, `items(skill_id)`).
- Armadilha no seed: mudaria os testes da situação de cada Ofício; entra quando a tela precisar.
- Decidir aqui FSRS, XP e acerto da armadilha: é a regra da fixação (ATL-187).

## 5. Recomendado
1A, 2A, 3A, 4A, 5A, 6A. Simples (um item, que já tem log, XP de cartão e nunca prova) e com as
regras no banco. Decisões novas em `docs/06` no commit que as implementa (próximo número livre).

**Para o ATL-187 decidir** (o modelo deixa assim, sem regra nova): a tentativa é uma linha
comum de `review_logs` do cartão (`item_id` da armadilha, `attempt` e `response`); nunca prova
(`proof.ts:142`); não é erro do reforço (`snapshot.ts:175-183`); dá o XP de cartão. Falta
decidir: (a) acerto da fixação = acerto na 1ª tentativa (recomendado); (b) a armadilha não
agenda FSRS (`gradeOf` nulo para ela, recomendado; hoje a rota agendaria um `memory_states`
que o snapshot não mostra); (c) `new-cards.ts` ignorar tentativa em armadilha no limite do dia.

**Subtarefas, em ordem:**
1. **ATL-205 · Armadilhas no schema, migration, snapshot e docs/04** — colunas, CHECK, FK,
   gatilhos, `0001_armadilhas` com down; `TrapItem` e `traps` no core e no snapshot; `memory`
   sem armadilha; `trapOf` em `/api/items`; `docs/04`, `docs/03` (Entrada e saída), glossário;
   `seed.json` refeito. Opus. Depende de: nada.
2. **ATL-206 · Importação aceita e recusa armadilhas** — Zod, `check.ts`, `validate.ts`,
   `run.ts`, recusas 28 e 29, 26 com `trap_of`, limite 8 sem armadilhas, aviso, exemplo no
   `docs/09` e em `fixtures.ts`. Sonnet. Depende de: ATL-205 (colunas).
3. **ATL-207 · Skill gera as armadilhas** — seção na `SKILL.md`, cópia do `docs/09`
   sincronizada, exemplo validado com `pnpm import:validate`. Sonnet. Depende de: ATL-206.

**Pergunta para o Márcio.** Com uma armadilha por exercício, um Ofício passa de uns 35 para uns
56 itens, e o arquivo de 6 Ofícios da D-070 passa de uns 36 para uns 67 itens na amostra de
20% (uns 30 min em vez de 15). Opções: (a) manter 6 Ofícios e a conferência mais longa;
(b) 3 Ofícios por arquivo, mantendo os 15 min; (c) conferir as armadilhas só junto com o
exercício de origem sorteado. Recomendo (b). Até a resposta, a skill mantém a D-070.

## 6. Impacto em docs e testes
- **ATL-205:** `docs/04` (colunas, CHECK, gatilhos, seção Migrations com a 0001 e o aviso de
  que recriar `items` apaga os gatilhos), `docs/03` "Entrada e saída", `docs/07` (Armadilha),
  `docs/06`. Testes: `migrate.test.ts` (0001 com dados: down arquiva e apaga colunas, reaplica),
  `constraints.test.ts` (cada CHECK, FK, cascata, os dois gatilhos), `snapshot.test.ts`
  (armadilha fora de `memory`, dentro de `traps`), `export-fixture.test.ts`; `traps: []` nos
  snapshots montados à mão no core (mecânico).
- **ATL-206:** `docs/09` (campos, recusas 28 e 29, 26, regra 8, aviso, idempotência, exemplo).
  Testes: `schema.test.ts` (28), `check.test.ts`/`validate.test.ts` (29, máximo 3, regra 8,
  aviso), `run.test.ts` (armadilha antes da origem no arquivo grava; reimportar não duplica;
  arquivo sem armadilha continua válido), `recusas.test.ts` (linhas 28 e 29, 26 com `trap_of`).
- **ATL-207:** sem teste automático novo; o exemplo é o do `docs/09`, já testado no ATL-206.

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: pode seguir, com as correções abaixo, que valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| O down da 0001 não apaga a linha dela em `__drizzle_migrations`: o migrate seguinte pula a 0001 | importante | O fim de `0001_*.down.sql` apaga a linha (`created_at` = `when` da 0001 no journal). O teste "reaplica" do `migrate.test.ts` confere as colunas de volta. Escrito no `docs/04` |
| Origem que muda de tipo, dimensão ou Ofício depois de ter armadilha não é protegida | importante | Terceiro gatilho `BEFORE UPDATE OF kind, dimension, skill_id` que recusa a mudança numa origem com armadilha. No ATL-206, `state.ts` carrega do banco as armadilhas das origens do arquivo (`trap_of`), para a recusa 29 e para contar as 3 por origem, com teste |
| CHECK sem nome dá mensagem diferente das outras | menor | Cada regra nomeada no SQL com o mesmo nome do `check()` em `items.ts` |
| Armadilhas já gravadas contam no limite de 3 a 60 e nos mínimos | menor | `itemRows` traz `trap_of`; teste "banco com armadilhas não conta no 60 nem nos mínimos" |
| Depois de um down e de um novo migrate, as armadilhas ficam arquivadas para sempre | menor | Escrito no `docs/04` e testado no `migrate.test.ts`; o desenho não muda |
| Contrato `traps` para o ATL-187 | menor | `traps` tira as armadilhas com origem arquivada e inclui as armadilhas arquivadas com `archived: boolean`, para o ATL-187 ligar as tentativas à origem |
| Mensagem da recusa 29 com origem arquivada | menor | Mensagem própria ("origem arquivada") |
| Até o ATL-187 a armadilha aparece pela API e conta como cartão novo | menor | Escrito no plano e na D-124 como limite até o ATL-187 |
| Troca de origem na guarda do lote | menor | `trap_of` entra em `changedExamFields` (com `StateExam.trapOf`), cobrindo a recusa 26 e a guarda de corrida (409, D-098) |
| Testes que faltam | menor | `schema/schema.test.ts` (lista de FKs de `items`) no ATL-205; teste que compara a cópia do `docs/09` na skill com o original no ATL-207 |
| Conta da pergunta ao Márcio | menor | Corrigida: na mesma base, de 36 para 61 itens na amostra (uns 26 min). A ATL-207 mantém a D-070 até ele responder; recomendação (b) 3 Ofícios por arquivo |
