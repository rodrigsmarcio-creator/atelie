# ATL-188 · Guardar a hora em que a questão foi aberta (D-116)

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**.

## 1. Problema
1. A tentativa só guarda a hora do envio, dada pelo servidor (D-101). Não há onde guardar a
   abertura, e o ATL-189 precisa dela para contar a resposta das 00h05 no dia das 23h50.
2. A abertura tem de vir do servidor (D-116): nenhuma rota registra "abri esta questão".
3. `/api/review` não recebe nem confere uma abertura; abertura falsa, de outro item ou
   reaproveitada não pode virar histórico, que não se apaga.
4. O Gregor não recebe a hora de abertura na `Attempt`.

**Pronto quando:** migration 0002 reversível com tabela de aberturas e colunas em
`review_logs` com CHECK; `POST /api/openings` registra e devolve o identificador;
`/api/review` aceita `opening_id`, confere, grava `opened_at` e recusa o resto sem gravar;
sem `opening_id` tudo fica como hoje; `Attempt.openedAt` no contrato e no snapshot;
`docs/01`, `docs/03`, `docs/04` e `docs/06` atualizados; `pnpm test` verde.

## 2. O que foi verificado
- 1.1 `review_logs` não tem coluna de abertura e é append-only, sem `updated_at`
  (`packages/db/src/schema/review_logs.ts:7-43`; `docs/04-dados.md:192-214`).
- 1.2 Os CHECKs de `review_logs` são `check()` de tabela (`review_logs.ts:47-53`); com CHECK
  novo o `drizzle-kit` recria a tabela, como recriou `items` na 0001 (`drizzle/0001_armadilhas.sql:1-8`).
  Recriar `review_logs` é o pior lugar para perder dado. A 0001 resolveu à mão: `ADD COLUMN`
  com CHECK nomeado na coluna, snapshot e journal do `drizzle-kit`, down que tira colunas e
  apaga a linha em `__drizzle_migrations` (`0001_armadilhas.down.sql:1-16`;
  `meta/_journal.json`, `when` da 0001 = 1798171426274); o down é testado
  (`src/migrate.test.ts:15-19`, `:109-190`).
- 1.3 A ordem do down importa: a 0001 tira `trap_lure` antes de `trap_of` porque o CHECK de
  uma lê a outra (`0001_armadilhas.down.sql:5`). Gatilho que cita a coluna também sai antes.
- 2.1 `GET /api/round` não grava nada por regra (`apps/web/app/api/round/route.ts:7-8`, D-102);
  `GET /api/items` devolve lista paginada, não "uma questão aberta"
  (`apps/web/app/api/items/route.ts:42-50`).
- 2.2 Só gravação passa pela regra de mesma origem e `application/json`:
  `lerCorpoJson` → `exigirMesmaOrigem` (`apps/web/lib/api-pedido.ts:17-23`, `:70-77`, D-097);
  GET só passa pelo Host (`apps/web/lib/api-erro.ts:36-37`).
- 2.3 `ulid` já é dependência do `packages/db` (`packages/db/package.json:23`,
  `src/import/ids.ts:1`): o servidor gera o ID sem dependência nova.
- 3.1 `recordReview` procura o reenvio antes de qualquer recusa (`queries/record-review.ts:265-267`)
  e compara o que foi enviado em `isSameInput` (`:85-105`). Grava num lote com guarda pelas
  contagens; se algo mudou, refaz até 3 vezes (`:257`, `:357-381`).
- 3.2 A hora gravada é `now` do servidor ou 1 ms depois da última do Ofício, com
  `CLOCK_SKEW_MS = 60_000` (`record-review.ts:258-318`, D-103): `reviewed_at >= now` sempre.
- 3.3 O tempo de resposta acima de 24 h é gravado como 24 h e aceito
  (`apps/web/app/api/review/route.ts:12`, `:23-24`, `:40`, D-105).
- 3.4 Erro em formato único e códigos por recusa com status (`review/route.ts:53-69`).
- 3.5 Usuário único, sem login até o ATL-85 (D-097, D-035): não existe "outra pessoa" no banco.
- 4.1 `Attempt` não tem abertura (`packages/core/src/types.ts:100-114`); o snapshot monta as
  tentativas de `review_logs` (`queries/snapshot.ts:140-158`, `:232-245`).
- 4.2 `exactOptionalPropertyTypes: true` (`tsconfig.base.json:20`) e o fixture tem de sair
  igual ao que o seed gera (`src/export-fixture.test.ts:5-7`).
- 4.3 O dia do FSRS sai de `log.reviewedAt` em `derive-memory.ts:120`, no `packages/db`: o
  ATL-189 vai precisar de `opened_at` também no `HistoryLog` (`derive-memory.ts:25-30`).

## 3. Opções
**1A (recomendada). Tabela `item_openings` + `opening_id` e `opened_at` em `review_logs`.**
`item_openings`: `id` text PK (ULID do servidor), `item_id` NOT NULL FK → items RESTRICT
(D-062), `opened_at` text NOT NULL, `created_at`. Só INSERT. "Usada" não é coluna: é existir
tentativa com aquele `opening_id`, garantido por índice UNIQUE em `review_logs(opening_id)`.
Em `review_logs`: `opening_id` FK → item_openings RESTRICT e `opened_at`, nulos; CHECKs
nomeados `review_logs_opened_before_review` (`opened_at IS NULL OR opened_at <= reviewed_at`)
e `review_logs_opening_pair` (`(opening_id IS NULL) = (opened_at IS NULL)`, na coluna
`opened_at`); gatilho `review_logs_opening_match` (BEFORE INSERT) recusa abertura de outro item
ou com hora diferente da registrada. Migration `0002_hora_abertura` à mão, como a 0001: só
`CREATE TABLE`, `ADD COLUMN`, `CREATE UNIQUE INDEX`, `CREATE TRIGGER`. Down: gatilho, `opened_at`,
índice, `opening_id`, tabela, linha da 0002 em `__drizzle_migrations`.
Não muda: nenhuma linha antiga, nenhum UPDATE ou DELETE em `review_logs`. Risco baixo:
`opened_at` é cópia, mas o gatilho a amarra à abertura; as datas comparadas como texto valem
porque as duas saem de `toISOString()` no servidor. O down perde as horas de abertura (o dia
volta a ser o do envio): custo aceito e escrito no topo do down. Desfazer: o down.
**1B. Só `opening_id`, hora lida por join.** Sem cópia, mas snapshot, rebuild e ATL-189 fazem
join em toda leitura do histórico, e o CHECK contra `reviewed_at` não cabe sem gatilho. Risco médio.

**2A (recomendada). Rota própria `POST /api/openings`** com `{ "item_id" }`, pela `rota` e
`lerCorpoJson` (mesma origem, JSON, campo desconhecido recusado). Confere item existente (404
`item_inexistente`) e não arquivado (409 `item_arquivado`), grava a abertura com
`new Date().toISOString()` e devolve `{ id, itemId, openedAt }`. Cada pedido é uma abertura
nova: abrir de novo a mesma questão não é erro, e a abertura que não virou resposta fica sem
uso. Query `openItem(db, itemId, now)` em `queries/openings.ts`. Risco baixo.
**2B. Gravar no `GET /api/round` ou `GET /api/items`.** Contraria a D-102 na rodada, a lista
não é "uma questão", e GET não passa pela regra de mesma origem (2.2). Risco médio.

**3A (recomendada). Conferência no `recordReview`.** `ReviewInput.openingId?`; `/api/review`
aceita `opening_id` (ULID). Ordem: reenvio primeiro (`isSameInput` passa a comparar
`opening_id`; reenvio idêntico devolve o mesmo, D-101; mesmo ID com outra abertura é
`tentativa_diferente`); depois as recusas de item; depois a abertura, lida no mesmo lote de
leitura do item. Recusa nova `abertura_invalida` (409), sem gravar, quando a abertura não
existe, é de outro item, já está numa tentativa ou é depois de `now` (relógio do servidor
voltou). A mensagem pede para enviar sem a abertura ou abrir de novo. Duas tentativas com a
mesma abertura ao mesmo tempo: a segunda bate no UNIQUE, a guarda vê `review_logs` mudar e
refaz, e na volta recusa como "já usada". Sem `opening_id`: igual a hoje, `opened_at` nulo.
D-105 (24 h) e D-103 (hora depois das gravadas) não mudam: `opened_at <= now <= reviewed_at`.
Abertura antiga (mais de 24 h) é aceita e gravada: quem decide se ela conta é a tolerância do
ATL-189. **"De outra pessoa" hoje** quer dizer abertura inexistente (inventada) ou de outro
item; com login (ATL-85) e um usuário só, nada muda; coluna de usuário só se houver mais de um.
**3B. Abertura inválida é ignorada e a resposta grava sem ela.** Não trava o aluno, mas o
reenvio idêntico (com a abertura) deixaria de ser reconhecido. Risco médio.

**4A (recomendada). Contrato `Attempt.openedAt?: ISODate | null`** (ausente ou `null` = sem
abertura: vale o envio). O snapshot só põe o campo quando a linha tem `opened_at`, então o
fixture não muda. Sem regra nova no Gregor (é o ATL-189). `docs/03` (contrato D-081) e
`docs/04` descrevem.

## 4. O que não fazer
- Hora de abertura vinda do navegador: o aluno adiantaria ou atrasaria o relógio (D-116).
- Token assinado (HMAC) no lugar da tabela: pede segredo no deploy, que é do Márcio, e não
  impede reuso sem guardar algo.
- Coluna `used` em `item_openings`: seria UPDATE; o UNIQUE em `review_logs` já diz.
- Recalcular `answer_ms` pela abertura: o tempo continua o do app (D-105); a abertura serve ao dia.
- Deixar o `drizzle-kit` gerar a 0002: recriaria `review_logs` (1.2).
- Expiração da abertura no servidor: cria barreira (D-118); a tolerância é do ATL-189.
- Limpar aberturas sem uso: a tabela é pequena perto de `review_logs`; fica para quando medir.

## 5. Recomendado
1A, 2A, 3A e 4A: o banco é a última linha (skill `atelie-dados`), nada de UPDATE em
`review_logs`, gravação só por POST de mesma origem (D-097) e o reenvio continua idempotente
(D-101). Decisão nova **D-125** no commit da ATL-210, completada na ATL-211.

1. **ATL-210 · [Dados] Tabela de aberturas, colunas e migration 0002.** Schema Drizzle
   (`item_openings.ts`, colunas e CHECKs em `review_logs.ts`, índice UNIQUE), 0002 e down à
   mão, snapshot e journal do `drizzle-kit`, `baseRows` de teste, `Attempt.openedAt` em
   `types.ts` e no snapshot, `docs/03` e `docs/04`, D-125. Opus. Depende de: nada.
2. **ATL-211 · [Web] `POST /api/openings` e abertura no `/api/review`.** `openItem`, conferência
   no `recordReview`, `opening_id` na rota, recusa `abertura_invalida`, `docs/01` (tabela de
   rotas), complemento da D-125. Opus (o ticket diz Sonnet, mas mexe na guarda do lote, D-101).
   Depende de: ATL-210 (tabela e colunas).

## 6. Impacto em docs e testes
- **Docs:** `docs/04` (tabela `item_openings`, colunas, gatilho, consulta); `docs/03`
  (`Attempt.openedAt`); `docs/01` (rota nova e `opening_id`); `docs/06` (D-125). Para o
  ATL-189: o dia do FSRS está no `derive-memory` (4.3), que vai precisar de `opened_at` no
  `HistoryLog`.
- **Quebram:** `schema.test.ts` e `constraints.test.ts` se listam tabelas, colunas ou gatilhos;
  `isSameInput` muda, mas reenvio sem abertura segue igual. O fixture não muda.
- **Faltam, ATL-210:** up cria tabela, colunas, índice e gatilho, e guarda os logs; down tira
  tudo e apaga o registro; up de novo funciona; CHECK recusa abertura depois do envio e par
  incompleto; UNIQUE recusa a mesma abertura duas vezes; gatilho recusa outro item e hora
  diferente; FK recusa abertura inexistente; snapshot traz `openedAt` só quando há.
- **Faltam, ATL-211 (datas fixas, fuso `America/Sao_Paulo`):** abertura às 23h50 (02:50Z) e
  envio às 00h05 (03:05Z) guardam as duas horas; reenvio idêntico não duplica; mesmo ID com
  outra abertura é `tentativa_diferente`; abertura inexistente, de outro item, já usada ou
  depois do envio é 409 `abertura_invalida` sem gravar; sem `opening_id` grava `opened_at`
  nulo; `/api/openings` com item inexistente (404), arquivado (409), outro site (403), tipo
  errado (415) e campo desconhecido (400).

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: corrigir antes; as correções abaixo são certas e valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| ATL-210 sozinha não compila (`LogRow` em `record-review.ts` e `seed-history.ts` com `satisfies`) | importante | A ATL-210 põe `openingId: null, openedAt: null` nos dois lugares |
| Testes de `migrate.test.ts` quebram com a 0002; down da 0001 com a 0002 registrada faz o migrate pular a 0001 | importante | Os testes rodam os downs em ordem inversa (0002, depois 0001, depois 0000); o cabeçalho do down da 0002 diz que os downs vão do último para o primeiro; contagens e `EXPECTED_TABLES` atualizadas. `migrate.test.ts` entra em "Quebram". Teste de down da 0002 com uma tentativa que tem abertura |
| O ATL-189 não chega ao banco: `HistoryLog`/`selectLogs` sem `opened_at`; o dia do FSRS (`derive-memory`) e a ofensiva/"acerto de hoje" do `outcomeOf` se decidem no banco | importante | A ATL-210 põe `openedAt` no `HistoryLog` e no `selectLogs`, sem regra nova. Nota para o ATL-189: `derive-memory` e `outcomeOf` também passam a usar a abertura, com teste no banco |
| Brecha para jogar a resposta para um dia anterior (abrir às 23h59 e responder dois dias depois) | importante | Nota para o ATL-189: a tolerância limita a distância entre abertura e envio e só puxa para o dia anterior ao do envio |
| Aluno pode ficar sem gravar a resposta (aba duplicada, relógio que volta, falha do `POST /api/openings`, reenvio com abertura nova) | importante | Contrato do app no `docs/01`: diante de `abertura_invalida`, o app reenvia sozinho com o mesmo `id` e sem `opening_id`; se a abertura falhar, responde sem ela; a abertura acompanha a tentativa pendente sem mudar nos reenvios (D-118) |
| Testes que faltam | menor | Duas tentativas com a mesma abertura ao mesmo tempo (`Promise.all`): uma grava, a outra 409 `abertura_invalida`, nunca 500 |
| Gatilho roda antes da FK e do CHECK | menor | Os testes esperam o erro que de fato sai (gatilho para abertura inexistente e para `opening_id` sem `opened_at`; CHECK só para `opened_at` sem `opening_id`) |
| Rota própria muda o critério do ticket | menor | A D-125 diz que troca "rota da rodada ou do item" por `POST /api/openings`, e por quê |
| Gatilho fora do schema do drizzle | menor | Aviso no `docs/04`: recriar `review_logs` apagaria o gatilho; o teste de constraints pega. Linhas citadas corrigidas na implementação |
