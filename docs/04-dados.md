# 04 · Modelo de dados

Schema v1 de `packages/db`. SQLite, Drizzle, migrations versionadas. Regras
gerais em `CLAUDE.md` e na skill `atelie-dados`; este documento é a referência
do que existe e por quê.

Convenções:

- IDs são ULID (`text`, 26 chars). Gerados na aplicação.
- Datas em ISO 8601 UTC (`text`). Conversão para o fuso do usuário na borda.
- Minutos e segundos são inteiros. Percentuais são `real` entre 0 e 1,
  menos `subjects.weight`, inteiro de 0 a 100.
- Toda tabela tem `created_at`. As mutáveis têm `updated_at`. A aplicação
  preenche as duas quando o código não passa valor, e `updated_at` se renova a
  cada alteração (D-061).
- Booleanos são `integer` 0/1 com `CHECK (col IN (0,1))` (D-061).
- Enumerações são `text` com `CHECK (col IN (...))`. Sem tabela de lookup.
- `PRAGMA foreign_keys = ON` em toda conexão (não é padrão do SQLite).

## Mapa

```
programs ──< subjects (program_id opcional)
subjects ──< skills ──< items ──< review_logs ──< explanation_grades (1:1)
              │  │        │
              │  │        ├──< item_openings ── review_logs (opening_id, no máximo 1)
              │  │        └──< memory_states (1:1, cache)
              │  └──< proofs
              └──< skill_prereqs (auto-relação)
skills >──< materials (via material_skills)
plans ──< plan_items >── skills
settings (independente); imports (auditoria, citada por explanation_grades)
```

## Tabelas

### `programs` — cursos

Nível **curso** acima da matéria, só no backend: sem tela no MVP (D-046). Vem
da grade de referência que a Jane usa para quebrar matéria ampla (D-045).

| coluna | tipo | regra |
|---|---|---|
| id | text PK | ULID |
| name | text NOT NULL UNIQUE | "Direito" |
| reference | text NOT NULL | grade de referência em texto livre: curso, instituição e ano ("Direito, USP, grade 2025") |
| archived_at | text | soft delete: curso encerrado continua ligado às matérias |
| created_at, updated_at | text NOT NULL | |

`reference` é texto livre de propósito (D-056): separar em colunas só quando o
mini curso (ATL-120) precisar.

### `subjects` — matérias

| coluna | tipo | regra |
|---|---|---|
| id | text PK | ULID |
| name | text NOT NULL UNIQUE | "Cálculo I" |
| program_id | text FK → programs | ON DELETE RESTRICT; nulo permitido (matéria avulsa, sem curso) |
| short_name | text | "Cálculo", para chips |
| color | text NOT NULL | hex, `CHECK (length = 7)` |
| icon | text NOT NULL | id do ícone na UI |
| weight | integer NOT NULL DEFAULT 0 | 0–100, `CHECK (weight BETWEEN 0 AND 100)` |
| exam_at | text | prazo de prova, se houver (não entra no cálculo do MVP) |
| archived_at | text | soft delete com motivo claro: matéria encerrada continua na Árvore e vale como pré-requisito, mas a sessão do dia não agenda nada dela (`SubjectState.archived`, D-092) |
| created_at, updated_at | text NOT NULL | |

### `skills` — Ofícios (nós da Árvore)

| coluna | tipo | regra |
|---|---|---|
| id | text PK | |
| subject_id | text NOT NULL FK → subjects | ON DELETE RESTRICT |
| name | text NOT NULL | |
| label | text | nome curto para a Árvore |
| description | text | |
| icon | text NOT NULL | |
| depth | integer NOT NULL | profundidade na Árvore (o anel da roda), `CHECK (depth >= 1)` |
| lane | real NOT NULL DEFAULT 0 | posição lateral, `CHECK (lane BETWEEN -1 AND 1)` |
| estimated_minutes | integer NOT NULL | `CHECK (estimated_minutes BETWEEN 10 AND 40)` |
| origin | text NOT NULL | `CHECK (origin IN ('manual','ia','import'))` |
| reviewed_by_user | integer NOT NULL DEFAULT 0 | 0/1, `CHECK (reviewed_by_user IN (0,1))` |
| source_material_id | text FK → materials ON DELETE SET NULL | capítulo de livro que virou Ofício |
| study_explanation | text | texto de estudo: explicação em markdown |
| study_recommendations_json | text | texto de estudo: JSON `{ material_id, page_from?, page_to?, note? }[]`, `CHECK (study_recommendations_json IS NULL OR json_valid(study_recommendations_json))` |
| study_guidance | text | texto de estudo: orientações em markdown (como estudar, o que observar) |
| study_faq_json | text | texto de estudo: JSON `{ question, answer }[]`, `CHECK (study_faq_json IS NULL OR json_valid(study_faq_json))` |
| not_applicable_json | text NOT NULL DEFAULT '[]' | dimensões que **não se aplicam** ao Ofício, marcadas pela Jane (D-043): JSON com zero ou mais de `"fluencia"`, `"problemas"`, `"explicacao"`, sem repetir. `CHECK (json_valid(not_applicable_json))` |
| created_at, updated_at | | |

`UNIQUE (subject_id, name)`.

As páginas do material de origem (`source.page_from` e `source.page_to` na
importação) ficam em `material_skills`, não em `skills`.

**Texto de estudo** (`study_*`, D-052, D-056): tudo opcional, lido na fase
Aprender do Ofício sem nenhuma tentativa. Ler esse texto **não grava
tentativa** (nenhuma linha em `review_logs`): não dá XP, não conta para a
ofensiva e não sobe domínio (D-013). As recomendações apontam para `materials`
pelo `material_id`, resolvido na importação a partir do nome ou do link; não
são copiadas para `material_skills`. O snapshot do Gregor leva só `hasStudy`: há
explicação ou orientações (só espaços não conta), ou ao menos uma recomendação ou
dúvida (D-094). Limites de tamanho no
`docs/09-schema-importacao.md`.

**"Não se aplica"** (`not_applicable_json`, D-043, D-057): Compreensão
conceitual e Autonomia sempre se aplicam, então `"conceitual"` e `"autonomia"`
são recusados. O SQLite não deixa conferir os valores de uma lista num `CHECK`
(seria uma subconsulta), então a lista é validada pelo Zod na importação e na
API, os dois únicos caminhos que escrevem aqui. Lista vazia: as 5 dimensões se
aplicam.

### `skill_prereqs` — arestas do grafo

| coluna | regra |
|---|---|
| skill_id | text NOT NULL FK → skills ON DELETE CASCADE |
| prereq_id | text NOT NULL FK → skills ON DELETE CASCADE |
| created_at | text NOT NULL |
| PK (skill_id, prereq_id) | |
| `CHECK (skill_id <> prereq_id)` | |

Aciclicidade é validada na importação e na API (`core/graph/validate`). O
banco não consegue garantir; por isso só esses dois caminhos escrevem aqui.

### `items` — questões e cartões

| coluna | tipo | regra |
|---|---|---|
| id | text PK | |
| skill_id | text NOT NULL FK → skills ON DELETE CASCADE | |
| kind | text NOT NULL | `CHECK (kind IN ('multipla_escolha','cartao','aberta'))` |
| prompt | text NOT NULL | enunciado / frente |
| options_json | text | JSON `string[]` com exatamente 4 alternativas. Obrigatório em `multipla_escolha`; opcional em `cartao` (com alternativas = cartão de alternativas, sem = cartão dissertativo, D-043); nulo em `aberta`. `CHECK (options_json IS NULL OR (json_valid(options_json) AND json_array_length(options_json) = 4))`, `CHECK ((kind = 'multipla_escolha' AND options_json IS NOT NULL) OR kind = 'cartao' OR (kind = 'aberta' AND options_json IS NULL))` |
| answer | text NOT NULL | índice 0–3 (ME e cartão de alternativas) ou texto (cartão dissertativo e aberta) |
| explanation | text NOT NULL | `CHECK (length(explanation) >= 20)` — C-04 |
| difficulty | integer | 1–3, opcional, `CHECK (difficulty IS NULL OR difficulty BETWEEN 1 AND 3)` |
| dimension | text | dimensão que o item ajuda a provar, marcada pela Jane (D-057). `CHECK (dimension IS NULL OR dimension IN ('conceitual','fluencia','problemas','explicacao'))`, `CHECK (kind <> 'cartao' OR dimension IS NULL)`. Nulo = exercício geral, que conta só para a Autonomia |
| evidence | text | só em item conceitual: `CHECK (evidence IS NULL OR evidence IN ('reconhecimento','interpretacao','representacao','discriminacao'))`, `CHECK ((evidence IS NOT NULL) = (COALESCE(dimension, '') = 'conceitual'))`, `CHECK (COALESCE(evidence, '') <> 'interpretacao' OR kind = 'multipla_escolha')` |
| category | text | só em item de problemas: `CHECK (category IS NULL OR category IN ('rotineira','nao_rotineira','transferencia'))`, `CHECK ((category IS NOT NULL) = (COALESCE(dimension, '') = 'problemas'))` |
| expected_seconds | integer | tempo esperado, só em item de fluência e opcional; sem ele, o item não tem relógio (C-10). `CHECK (expected_seconds IS NULL OR (COALESCE(dimension, '') = 'fluencia' AND expected_seconds BETWEEN 1 AND 3600))` |
| followup | text | pergunta complementar, só em item de explicação: `CHECK ((followup IS NOT NULL) = (COALESCE(dimension, '') = 'explicacao'))` |
| rubric_json | text | rubrica do item de explicação: objeto JSON com as chaves `correcao`, `justificativa`, `coerencia`, `aplicacao` e `limitacoes`, cada uma com o texto do que vale nota 2 neste item. `CHECK ((rubric_json IS NOT NULL) = (COALESCE(dimension, '') = 'explicacao'))`, `CHECK (rubric_json IS NULL OR json_valid(rubric_json))`, `CHECK (COALESCE(dimension, '') <> 'explicacao' OR kind = 'aberta')` |
| origin | text NOT NULL | `CHECK IN ('manual','ia','import')` |
| reviewed_by_user | integer NOT NULL DEFAULT 0 | 0/1, `CHECK (reviewed_by_user IN (0,1))` |
| source_material_id | text FK → materials ON DELETE SET NULL | |
| source_page | integer | |
| archived_at | text | item errado sai da fila sem apagar histórico |
| trap_of | text FK → items ON DELETE CASCADE | armadilha: o exercício de origem (D-124). `CHECK (trap_of IS NULL OR (kind = 'cartao' AND options_json IS NOT NULL))` (`items_trap_only_choice_card`); origem do mesmo Ofício e exercício pelos gatilhos abaixo |
| trap_lure | integer | armadilha: índice 0–3 da alternativa errada que parece certa. `CHECK ((trap_lure IS NULL) = (trap_of IS NULL))` (`items_trap_lure_iff_trap_of`), `CHECK (trap_lure IS NULL OR (trap_lure BETWEEN 0 AND 3 AND CAST(trap_lure AS text) <> answer))` (`items_trap_lure_range`) |
| created_at, updated_at | | |

Índice: `items(skill_id)`. Nenhum em `trap_of`: nenhuma consulta filtra por ele (o
snapshot lê todos os itens; a importação lê pelos Ofícios do arquivo).

**Marcação para as provas** (D-043, D-057). `dimension` substitui o antigo
`focus` da D-037, que só aceitava `'conceitual'`. Cada campo extra só existe na
dimensão que o usa, e os `CHECK` acima recusam a combinação errada:

| `dimension` | campos do item | para quê (`docs/03-gregor.md`, seção 9) |
|---|---|---|
| `conceitual` | `evidence` obrigatório (`interpretacao` só em ME) | 3 de 4 evidências, discriminação obrigatória |
| `fluencia` | `expected_seconds` opcional | 9 de 10, relógio só com tempo esperado |
| `problemas` | `category` obrigatório | rodada de 5: 2 rotineiros, 2 não rotineiros, 1 de transferência |
| `explicacao` | `followup` e `rubric_json` obrigatórios; `kind = 'aberta'` | rubrica avaliada pela Jane |
| nulo | nenhum | exercício geral: só a Autonomia |

Qualquer exercício (ME ou aberta) com acerto válido pode conquistar a
Autonomia, com ou sem `dimension`. Cartão nunca tem `dimension`, porque nunca
conquista prova (D-037).

**Armadilhas** (D-113, D-124). A armadilha é um cartão de alternativas ligado a
um exercício (múltipla escolha ou aberta, menos a Explicação) do mesmo Ofício,
escrito pela Jane para provar que o acerto no reforço fixou. `trap_of` aponta a
origem, `trap_lure` diz qual alternativa errada parece certa, e a `explanation`
diz por que ela engana e por que está errada. Cada exercício tem de 0 a 3
armadilhas ativas (a importação confere). A tentativa numa armadilha é uma linha
comum de `review_logs`, de cartão: nunca prova e nunca erro em `skills.errors` da
confiança. O `memory_states` dela é refeito pelo rebuild como o de qualquer cartão, e o
snapshot o traz em `traps[].card` (left join), fora de `memory`: é a data do teste de
fixação do exercício de origem (D-130). O estado da fixação não tem tabela nem coluna: o
Gregor o refaz do histórico.

Três gatilhos da migration 0001 guardam o que o CHECK não alcança, porque olha
outra linha (mensagem com o nome do gatilho):

- `items_trap_origin_insert` e `items_trap_origin_update` (`BEFORE INSERT` e
  `BEFORE UPDATE OF trap_of, skill_id`): a origem é do mesmo Ofício e não é
  cartão (o que inclui outra armadilha) nem Explicação. Origem inexistente cai na
  chave estrangeira.
- `items_trap_origin_locked` (`BEFORE UPDATE OF kind, dimension, skill_id`): o
  exercício com armadilha não vira cartão nem Explicação e não muda de Ofício. A
  dimensão pode mudar entre as outras.

O drizzle não conhece gatilho: recriar `items` numa migration futura os apaga, e o
teste de constraints falha.

### `review_logs` — o registro bruto. Append-only.

| coluna | tipo | regra |
|---|---|---|
| id | text PK | |
| item_id | text NOT NULL FK → items ON DELETE RESTRICT | nunca apagar item com log |
| skill_id | text NOT NULL FK → skills ON DELETE RESTRICT | desnormalizado de propósito: consulta por Ofício sem join |
| reviewed_at | text NOT NULL | |
| mode | text NOT NULL | `CHECK IN ('prova','retoque','sessao','simulado')`. `sessao` = tentativa feita dentro de um bloco da sessão do dia |
| correct | integer NOT NULL | 0/1, `CHECK (correct IN (0,1))`. Na Explicação é sempre 0 e **não quer dizer erro**: o app não a corrige, e o Gregor recebe `null` (D-100) |
| grade | integer | 1–4 para cartões (Errei, Difícil, Bom, Fácil), NULL para questões (o Gregor deriva a nota). `CHECK (grade IS NULL OR grade BETWEEN 1 AND 4)` |
| answer_ms | integer NOT NULL | tempo até responder, `CHECK (answer_ms >= 0)` |
| viewed_solution | integer NOT NULL DEFAULT 0 | C-05, `CHECK (viewed_solution IN (0,1))` |
| reasoning | text | raciocínio escrito, se houver (C-06) |
| response | text | resposta escrita: aberta, cartão dissertativo e o texto da Explicação. O XP do cartão dissertativo depende do mínimo escrito (D-043). Em item com alternativas, a lista das marcadas em JSON, na ordem (`[0,3]`), para o reenvio com outra escolha ser recusado (D-101) |
| followup_answer | text | resposta à pergunta complementar, só em item de explicação |
| attempt | integer | cartão de alternativas: tentativas usadas, `CHECK (attempt IS NULL OR attempt BETWEEN 1 AND 3)`. Com `correct = 1`, acertou nessa tentativa; com `correct = 0`, esgotou. O XP vem daqui (D-043). Sai da lista de escolhas, e não do pedido (D-101); nulo com a solução vista |
| round_id | text | ULID da **rodada** da Resolução de problemas: o app o calcula do Ofício e do histórico quando o Gregor monta o conjunto de 5 itens, e grava nas 5 tentativas; pedir a rodada duas vezes dá o mesmo (D-101). Nulo fora da rodada |
| timed | integer NOT NULL DEFAULT 0 | modo cronometrado, `CHECK (timed IN (0,1))` |
| session_id | text | o `planId` devolvido por `/api/session` (D-099). O plano é refeito quando o estado muda, e cada resposta o muda: tentativas do mesmo dia podem ter `session_id` diferentes. Para juntar as de um dia, use o dia da tentativa |
| opening_id | text FK → item_openings ON DELETE RESTRICT | abertura da questão registrada pelo servidor (D-116, D-125); nula quando o app não mandou abertura. `UNIQUE` (`review_logs_opening_id_unique`): uma abertura serve a uma tentativa só |
| opened_at | text | cópia de `item_openings.opened_at`, para o histórico não precisar de join. `CHECK review_logs_opened_before_review (opened_at IS NULL OR opened_at <= reviewed_at)` e `CHECK review_logs_opening_pair ((opening_id IS NULL) = (opened_at IS NULL))`. Nula: o dia da tentativa é o de `reviewed_at`. Preenchida, o Gregor decide se o dia é o da abertura (D-126) |
| free_practice | integer NOT NULL DEFAULT 0 | prática livre (D-140, D-151), `CHECK review_logs_free_practice_bool (free_practice IN (0,1))`. Com 1, a tentativa conta só para a ofensiva: `getStateSnapshot` e `selectLogs` (`queries/history.ts`, filtro `countedLog`) a deixam fora de provas, FSRS, XP, sessão e `memory:rebuild`. Conta como "já respondido" para a importação não mudar a questão |
| created_at | text NOT NULL | |

**Sem `updated_at`. Sem UPDATE. Sem DELETE.** Índice: `review_logs(item_id, reviewed_at)` e `review_logs(skill_id, reviewed_at)`.

O gatilho `review_logs_opening_match` (BEFORE INSERT, só com `opening_id`) recusa a
tentativa cuja abertura não existe, é de outro item ou tem hora diferente da registrada. Ele
roda antes da chave estrangeira e dos CHECKs: abertura inexistente e `opening_id` sem
`opened_at` saem com o nome dele; `opened_at` sem `opening_id` sai pelo CHECK do par. As
datas são comparadas como texto, o que vale porque as duas saem de `toISOString()` no
servidor. O drizzle não conhece gatilho: recriar `review_logs` numa migration futura o
apaga, e o teste de constraints falha.

Os **2 dias diferentes** das provas Compreensão conceitual e Fluência não têm
coluna: o Gregor tira o dia da tentativa de `reviewed_at` e `opened_at` com o fuso de
`settings`, como na ofensiva (`countedAt`, D-126: a abertura do dia anterior perto da
meia-noite, senão o envio). O `round_id` não ganha índice: o Gregor recebe o
histórico inteiro do Ofício pelo `review_logs(skill_id, reviewed_at)`.

É daqui que saem a **ofensiva** (qualquer linha conta como dia) e o **XP**
(derivados pelo Gregor; ver "O que não está no banco").

### `item_openings` — quando a questão foi aberta. Só INSERT.

| coluna | tipo | regra |
|---|---|---|
| id | text PK | ULID gerado pelo servidor |
| item_id | text NOT NULL FK → items ON DELETE RESTRICT | nunca apagar item com histórico (D-062) |
| opened_at | text NOT NULL | hora do servidor ao registrar a abertura, nunca a do aparelho (D-116) |
| created_at | text NOT NULL | |

Cada pedido de abertura é uma linha nova; abrir de novo a mesma questão não é erro. "Usada"
não é coluna (seria UPDATE): é haver linha em `review_logs` com aquele `opening_id`, e o
`UNIQUE` de lá impede o reuso. Abertura que não virou resposta fica sem uso. Sem expiração:
quem decide se uma abertura antiga conta para o dia é o Gregor, com a tolerância de
`params.ts` (`OPENING_TOLERANCE_MINUTES`, D-126); o banco e a rota não a conhecem.

### `explanation_grades` — notas da Jane para a Explicação. Append-only.

A prova Explicação depende da avaliação da Jane, feita fora do app e trazida
pela importação (D-043). Enquanto a tentativa não tem linha aqui, ela fica
"aguardando avaliação" e não conta. O snapshot do Gregor marca `awaitingGrade` na tentativa
de Explicação sem solução vista e sem nota importada até `now` (`imports.ran_at`, D-119).

| coluna | tipo | regra |
|---|---|---|
| id | text PK | ULID vindo do arquivo de notas da Jane (idempotência) |
| review_log_id | text NOT NULL UNIQUE FK → review_logs ON DELETE RESTRICT | a tentativa avaliada; uma nota por tentativa |
| skill_id | text NOT NULL FK → skills ON DELETE RESTRICT | desnormalizado, como em `review_logs` |
| correcao | integer NOT NULL | `CHECK (correcao BETWEEN 0 AND 2)` |
| justificativa | integer NOT NULL | idem |
| coerencia | integer NOT NULL | idem |
| aplicacao | integer NOT NULL | idem |
| limitacoes | integer NOT NULL | idem |
| feedback | text | comentário da Jane para o Márcio |
| graded_at | text NOT NULL | quando a Jane avaliou |
| import_id | text NOT NULL FK → imports ON DELETE RESTRICT | arquivo de onde veio |
| created_at | text NOT NULL | |

**Sem UPDATE. Sem DELETE**, como `review_logs`: a nota é um fato do histórico.
Para reavaliar, o Márcio faz outra tentativa. A tabela guarda só as notas; se
elas aprovam ou não (8 de 10, Correção e Justificativa em 2) é conta do Gregor,
com os números de `params.ts`. Para o `core`, "`rubric` com os 5 valores"
(seção 9 do `docs/03-gregor.md`) é a existência desta linha. Formato do arquivo
de notas no `docs/09-schema-importacao.md` (ATL-166).

### `proofs` — provas conquistadas por Ofício

| coluna | regra |
|---|---|
| skill_id | FK → skills ON DELETE CASCADE |
| kind | `CHECK IN ('conceitual','fluencia','problemas','autonomia','explicacao')` |
| review_log_id | NOT NULL FK → review_logs ON DELETE RESTRICT, a tentativa que completou o critério (na Explicação, a tentativa avaliada). Toda prova nasce de uma tentativa (D-062) |
| earned_at | text NOT NULL; faz o papel de `created_at` |
| PK (skill_id, kind) | uma prova de cada dimensão por Ofício |

Derivável de `review_logs` + `explanation_grades` + `core/evaluateProofs`, mas
materializada porque a Árvore lê isso a cada render. O `memory:rebuild` só
acrescenta o que falta nesta tabela, e só com `--apply` (abaixo). A prova Explicação nasce na importação das notas, não
na tentativa: a importação chama `evaluateProofs` na mesma transação. Nesse
caso o `earned_at` é o momento da importação.

### `memory_states` — cache do escalonador (FSRS)

| coluna | tipo | regra |
|---|---|---|
| item_id | text PK FK → items ON DELETE CASCADE | |
| due_at | text | próxima revisão |
| stability | real | FSRS |
| difficulty | real | FSRS |
| scheduled_days | integer NOT NULL DEFAULT 0 | intervalo agendado pelo FSRS, `CHECK (scheduled_days >= 0)` |
| learning_steps | integer NOT NULL DEFAULT 0 | passo da aprendizagem curta, gerido pelo FSRS, `CHECK (learning_steps >= 0)` |
| reps | integer NOT NULL DEFAULT 0 | `CHECK (reps >= 0)` |
| lapses | integer NOT NULL DEFAULT 0 | `CHECK (lapses >= 0)` |
| state | integer NOT NULL DEFAULT 0 | estado do cartão no `ts-fsrs`: 0 New, 1 Learning, 2 Review, 3 Relearning. `CHECK (state IN (0,1,2,3))` |
| last_review_at | text | |
| algo_version | text NOT NULL | `'fsrs-<versão>'`, a do algoritmo em uso |
| created_at, updated_at | text NOT NULL | |

As colunas são o `Card` do `ts-fsrs` 5.4 (D-062), menos o `elapsed_days`,
que é derivado e sai na versão 6. Índice: `memory_states(due_at)`. **Nunca**
guardar recuperabilidade. Reconstruível por `pnpm memory:rebuild` (abaixo). Adicionou
coluna → atualize o rebuild no mesmo commit. Não há intervalo fixo nosso
(D-023): o `learning_steps` é estado do próprio FSRS.

**`pnpm memory:rebuild`** (D-091) lê o histórico inteiro e refaz esta tabela. Usa a
conta de `packages/db/src/derive-memory.ts`, a mesma do seed.

- **Memória:** apagada e refeita. O FSRS agenda as revisões válidas na ordem do instante que
  vale para o dia (`countedAt`: a abertura do dia anterior perto da meia-noite, senão
  `reviewed_at`; empate pelo envio e pelo ID), recebendo também o envio, de onde conta o
  passo curto (D-126). Assim respostas de abas cruzadas (aberta às 23h50 e enviada às 00h05,
  com outra aberta e enviada às 23h58 no meio) nunca agendam antes da última revisão.
  `created_at` e `updated_at` são o `countedAt` da primeira e da última revisão válida do
  item. Solução vista e cartão sem nota não entram.
- **Provas:** por padrão, só lista as que o histórico dá e a tabela não tem;
  `pnpm memory:rebuild --apply` as grava. Nunca tira nem altera prova gravada. Com a
  tabela vazia, `--apply` refaz todas, menos a de dimensão marcada depois como "não se
  aplica" (D-083). A ordem do histórico das provas é a do envio (`reviewed_at`, depois o
  ID); só o dia de cada tentativa é o da abertura, quando o Gregor a aceita (D-126).
- **Sem relógio:** as datas saem do histórico, e rodar de novo dá o mesmo resultado. O
  dia é o do `fuso_horario` de `settings`.
- **Tudo ou nada:** se uma tentativa ou nota entrar durante a conta, nada é gravado e
  o comando pede para rodar de novo.
- Aceita banco local ou remoto, e nunca escreve em `review_logs` nem em
  `explanation_grades`.

### `materials` — Acervo (Biblioteca)

| coluna | tipo | regra |
|---|---|---|
| id | text PK | |
| kind | text NOT NULL | `CHECK IN ('pdf','video','link','nota','livro','markdown')` |
| title | text NOT NULL | |
| author | text | |
| path | text | nome do arquivo relativo a `data/acervo/`, para `pdf` e `markdown` |
| url | text | para `video`/`link` |
| body | text | texto da `nota` (obrigatório) ou do `.md` enviado pela tela (D-063) |
| pages | integer | `CHECK (pages IS NULL OR pages >= 1)` |
| progress | real NOT NULL DEFAULT 0 | 0–1 (`CHECK`), informativo: **não entra em domínio** |
| meta_json | text | capa, glifo, capítulo atual; `CHECK json_valid` |
| created_at, updated_at | | |

CHECKs por tipo (D-063): `(path IS NOT NULL) = (kind IN ('pdf','markdown'))`,
`(url IS NOT NULL) = (kind IN ('video','link'))`, `body` só em `nota` e
`markdown`, e obrigatório em `nota`. O `markdown` é o `.md` guardado até a Jane
transformá-lo em JSON (D-028). Enviado pela tela, ele guarda o nome em `path` e
o texto em `body` (D-036); citado por nome, só o `path`. Quando o texto chega, o
material citado é achado pelo caminho exato ou, se o nome veio sem pasta, pelo
nome do arquivo, quando só um o usa; texto já guardado não é trocado (D-098). Extração de PDF e de link: fora do MVP.

`UNIQUE (path)` e `UNIQUE (url)`. No SQLite, `NULL` não colide com `NULL`, então
o UNIQUE só vale onde a coluna está preenchida. São a chave do **material
citado por nome** (D-049): a importação procura o material por `path` ou `url`
e, se não existir, cria a entrada com ULID novo, título igual ao nome do
arquivo sem extensão (ou ao link) e tipo deduzido:

| citado como | `kind` | coluna |
|---|---|---|
| nome terminado em `.pdf` | `pdf` | `path` |
| nome terminado em `.md` | `markdown` | `path` |
| link `http://` ou `https://` | `link` | `url` |

Outra extensão é erro na importação. O `UNIQUE` diferencia maiúsculas
(`Calculo.pdf` e `calculo.pdf` são dois materiais); o validador avisa quando
isso acontece, sem normalizar.

**PDF e markdown citados por nome são só referência** (D-050, D-056): o arquivo
fica no PC em `data/acervo/` e não vai para o banco nem para a nuvem; a linha
guarda só o `path`, sem `body`. O Márcio abre o arquivo fora do app.

### `material_skills`

`material_id` FK, `skill_id` FK (as duas ON DELETE CASCADE), `page_from`,
`page_to`, `created_at`, PK composta. Páginas `>= 1` e `page_from <= page_to`
quando as duas existem. Um material pode servir a vários Ofícios (livro por
capítulo).

### `plans` e `plan_items` — o que o Gregor decidiu

`plans`: `id`, `generated_at`, `mode` (`CHECK IN ('completa','curta')`),
`params_json` (cópia dos params), `state_hash` (SHA-256 do snapshot com o dia no
lugar da hora, do modo e dos params, e do plano escolhido do dia quando há um,
em forma canônica; sem escolha ele não entra e o hash é o de antes: o mesmo hash
é o mesmo plano, que não se grava duas vezes; D-099, D-132). O plano não se altera: `generated_at` faz o papel de `created_at`
e não há `updated_at` (D-063).

`plan_items`: `id`, `plan_id` FK CASCADE, `block` (`CHECK BETWEEN 1 AND 4`),
`position` (`>= 0`), `kind` (`CHECK IN ('revisao_previa','materia_nova','reforco','cartoes')`,
e o tipo acompanha o número do bloco), `skill_id` FK RESTRICT, `item_ids_json`
(`DEFAULT '[]'`), `minutes` (`>= 0`), `skipped` (0/1; blocos pulados ficam
registrados), `reason_json` (obrigatório), `breakdown_json`, `scheduled_start`
(preenchido pelo Planejar quando o evento é criado), `google_event_id` (idem),
`done_at`, `created_at`, `updated_at`. No bloco 2, `item_ids_json` é a lista de
exercícios na ordem (D-122). Não há coluna para `learnMinutes`, para o motivo e os
minutos de cada exercício (`exercises`) nem para o motivo do bloco: a sessão se refaz igual a partir do
estado e do `generated_at`; num plano antigo, a leitura aparece só na frase do
motivo. Uma linha por item da sessão; bloco
pulado é uma linha sem Ofício: `CHECK ((skill_id IS NULL) = (skipped = 1))`
(D-063). `UNIQUE (plan_id, block, position)`.

Índice: `plan_items(plan_id, scheduled_start)`. Planos antigos não são
apagados: são o histórico de "o que o sistema mandou". Os campos do Google
Agenda são afinados no ticket do Planejar (A-007).

### `settings`

Chave-valor (`key` PK, `value_json` com `CHECK json_valid`, `created_at`,
`updated_at`). Um usuário, sem tabela `users`. As chaves são validadas pelo Zod,
não por `CHECK`, porque o Google Agenda vai somar outras: `fuso_horario` e `tema`
na borda (rota), `plano_do_dia` em `packages/db` (`queries/chosen-plan.ts`), na
leitura e na escrita, porque o valor entra no hash do plano. Chaves:

| chave | valor | padrão |
|---|---|---|
| `fuso_horario` | fuso do "dia" da ofensiva | `America/Sao_Paulo` |
| `tema` | paleta ativa: `tokyo` (E), `borgonha` (G), `verde` (H) | `borgonha` |
| `plano_do_dia` | o plano que o aluno escolheu: `{ "dia": "AAAA-MM-DD", "plano": CustomPlan }`, em forma canônica (chaves em ordem fixa, matérias na ordem recebida). Vale só no `dia` (fuso de `fuso_horario`); de outro dia ou ilegível = sem escolha, sem erro. Escolher de novo troca; só o modo, ou nada, não apaga: com a escolha de hoje, o modo troca só o `mode` dela e `{}` não muda nada; sem ela, nada é gravado. Só o `DELETE /api/session/plan` apaga a chave (D-132, D-139) | sem escolha |

Dado de conexão do Google (acesso e renovação) **nunca** vai para o Git; onde
ele fica é decidido no ticket do Google Agenda (A-007).

### `imports` — auditoria da importação

`id`, `kind` (`CHECK IN ('conteudo','notas_explicacao')`, D-059), `file_name`,
`file_hash`, `ran_at`, `skills_inserted`, `items_inserted`, `grades_inserted`,
`skipped`, `errors_json`. Permite responder "de onde veio este item" e "de onde
veio esta nota".

A linha não se altera: `ran_at` faz o papel de `created_at`, sem `updated_at`.
Contadores `NOT NULL DEFAULT 0` e `>= 0`; arquivo de conteúdo tem
`grades_inserted = 0` e arquivo de notas tem `skills_inserted` e
`items_inserted` iguais a 0; `errors_json` `NOT NULL DEFAULT '[]'` com
`json_valid` (D-063). Só a execução bem-sucedida grava linha (arquivo recusado
não grava nada), então `errors_json` fica `[]`; `skipped` conta os Ofícios e
itens que já existiam, atualizados ou idênticos (D-066).

## Fora do MVP, não criar agora (D-009 em espírito)

- `notes` (captura rápida): fora do MVP.
- `availability`: substituída pela leitura do Google Agenda (D-021).
- Tabela de XP, de nível ou de ofensiva: derivados, não guardados.

## Migrations

- `pnpm --filter @atelie/db db:generate` (o `drizzle-kit generate`, com
  `packages/db/drizzle.config.ts`) gera em `packages/db/drizzle/`; você **lê o
  SQL** antes de aplicar. SQLite recria tabela para alterar coluna; é onde se
  perde dado.
- `pnpm db:migrate` aplica (`packages/db/src/migrate.ts`, migrator do
  `drizzle-orm` sobre o `@libsql/client`), lendo `DATABASE_URL` e, no Turso,
  `DATABASE_AUTH_TOKEN` (D-064).
- Uma migration por mudança lógica, com `down` testado. O `down` é escrito à
  mão em `NNNN_nome.down.sql`, ao lado do `up` (D-064).
- Nunca editar migration aplicada.
- `0001_armadilhas` (D-124) acrescenta `items.trap_of` e `items.trap_lure` e os
  três gatilhos das armadilhas, escrita à mão só com `ADD COLUMN` e `CREATE
  TRIGGER`: o `drizzle-kit` recria `items` e a cópia lê colunas que ainda não
  existem. O snapshot e o journal são os gerados. O down arquiva as armadilhas
  (sem `trap_of` elas virariam cartões comuns), apaga os gatilhos e as colunas
  (`trap_lure` primeiro) e a linha da 0001 em `__drizzle_migrations` (`created_at`
  igual ao `when` do journal), para o migrate seguinte aplicá-la de novo. As
  colunas voltam vazias: as armadilhas arquivadas pelo down ficam arquivadas.
- `0002_hora_abertura` (D-125) cria `item_openings` e acrescenta
  `review_logs.opening_id`, `review_logs.opened_at`, o índice `UNIQUE` e o gatilho
  `review_logs_opening_match`, escrita à mão só com `CREATE TABLE`, `ADD COLUMN`,
  `CREATE UNIQUE INDEX` e `CREATE TRIGGER`: o `drizzle-kit` recria `review_logs`, o registro
  que não se apaga. O snapshot e o journal são os gerados. O down apaga o gatilho,
  `opened_at` (os CHECKs dela leem `opening_id`), o índice, `opening_id`, a tabela e a linha
  da 0002 em `__drizzle_migrations`. Perde as horas de abertura: as tentativas ficam e o dia
  delas volta a ser o do envio.
- `0003_pratica_livre` (D-151) acrescenta `review_logs.free_practice` com `ADD COLUMN`, escrita
  à mão pelo mesmo motivo da 0002 (e recriar a tabela apagaria o gatilho dela). O down tira a
  coluna e a linha da 0003 em `__drizzle_migrations`; as tentativas ficam e passam a contar
  como comuns, então rode o `memory:rebuild` depois.
- Os downs rodam do último para o primeiro. O migrator só aplica migration mais nova que a
  última registrada: desfazer a 0001 com a 0002 ainda registrada faz o migrate seguinte pular
  a 0001.
- Migration inicial (`0000_schema_v1`) cria tudo acima exceto o que a seção
  "Fora do MVP" lista, inclusive `programs`, `subjects.program_id`, os
  `UNIQUE` de `materials` e as colunas `study_*` de `skills` (ATL-123): não há
  migration 0001 para isso. O mesmo vale para as colunas das provas (ATL-153,
  D-057): `items.dimension`, `evidence`, `category`, `expected_seconds`,
  `followup`, `rubric_json` e as regras novas de `options_json`;
  `skills.not_applicable_json`; `review_logs.response`, `followup_answer`,
  `attempt` e `round_id`; a tabela `explanation_grades`; e `imports.kind` e
  `grades_inserted` (D-059). `items.focus` não
  existe mais.

## Seed (`pnpm db:seed`)

Cenário de desenvolvimento, nunca dado real:

- 2 matérias (Cálculo I, Redes), pesos 60/40.
- 8 Ofícios com grafo de pré-requisitos (dois ramos, uma junção).
- 95 itens, em `packages/db/seed/calculo.json` e `redes.json` (D-079): 25 no
  Ofício Dominado, com `dimension` em número suficiente para cada critério da
  seção 9 do `docs/03-gregor.md`, e 10 em cada um dos outros sete. Entram pela
  importação, como qualquer conteúdo.
- `review_logs` simulando 3 semanas (`packages/db/src/seed-history.ts`): um
  Ofício Dominado (as 5 dimensões, com uma rodada de problemas e duas notas da
  Jane), dois Liberados, um com erro recente (reforço), um "precisa revisar" com
  itens e cartões vencidos, e uma ofensiva de 7 dias, com recorde de 14. A memória e
  as provas saem dele pela conta do `memory:rebuild` (D-091).

**Data de referência.** As tentativas são contadas em dias antes dela, ao
meio-dia de São Paulo; só a última é relativa, 10 minutos antes. O comando usa a
hora atual. O cenário envelhece: sem estudar, a ofensiva zera em até dois dias.

**Onde roda.** Só em banco local (`file:`), com as tabelas criadas e sem dado que
não seja do seed (`settings` pode ter). Fora disso, recusa e não grava nada. O
app, sem `DATABASE_URL`, abre o `data/atelie.db`. Se o `.env` apontar para outro
banco, informe o caminho só no terminal (PowerShell):

```
$env:DATABASE_URL = 'file:./data/atelie.db'
pnpm db:migrate
pnpm db:seed
Remove-Item Env:DATABASE_URL
```

**Rodar de novo** avisa e não muda nada; se parou no meio, continua de onde
estava. **Para refazer o cenário:** feche o `pnpm dev` (no Windows ele prende o
arquivo), apague o arquivo do banco, o que leva junto as configurações salvas, e
rode os dois comandos. O seed nunca apaga.

O seed é o fixture dos testes de `core` também (exportado como JSON em
`packages/core/test/fixtures/seed.json`), para os dois lados usarem o mesmo
estado. `pnpm db:export-fixture` o refaz: semeia um banco em memória com a data
fixa `2026-12-15T15:00:00.000Z`, monta o `StateSnapshot` com a consulta
`queries/snapshot.ts` e grava o JSON. Não abre o banco de desenvolvimento. Mudou o
seed ou a consulta, um teste do `db` falha até o fixture ser exportado de novo.

A consulta deixa de fora o item arquivado (sai da fila), mas mantém as tentativas
dele, que contam para a ofensiva e o XP.

## Consultas previstas (e seus índices)

| Consulta | Índice |
|---|---|
| revisões vencidas: `memory_states WHERE due_at < ?`, com o início de **amanhã** no fuso do usuário: vence por dia, não por hora (D-092) | `memory_states(due_at)` |
| itens de um Ofício | `items(skill_id)` |
| histórico de um item | `review_logs(item_id, reviewed_at)` |
| histórico de um Ofício (domínio) | `review_logs(skill_id, reviewed_at)` |
| sessão do dia | `plan_items(plan_id, scheduled_start)` |
| explicações aguardando avaliação: `review_logs` de item `explicacao` sem linha em `explanation_grades` | `explanation_grades(review_log_id)` (o `UNIQUE`) |
| abertura já usada: `review_logs WHERE opening_id = ?` (D-125) | `review_logs(opening_id)` (o `UNIQUE`) |

Índice novo só com a consulta que o justifica.

## O que não está no banco

- Recuperabilidade (calculada pelo FSRS a partir do tempo decorrido).
- Domínio em si (calculado de `proofs`). `proofs` não é só cache: o `memory:rebuild` acrescenta
  as provas que faltam, mas nem toda prova gravada volta do histórico, como a de dimensão marcada
  depois como "não se aplica" (D-083, D-091). Não apague a tabela.
- Dia de calendário de cada tentativa (para os 2 dias das provas) e se a
  rubrica aprova: calculados pelo Gregor.
- **Ofensiva, XP e nível:** derivados de `review_logs` e `proofs` pelo Gregor,
  com os parâmetros em vigor. Sem tabela no MVP; se ficar lento, vira cache
  reconstruível.
- Arquivos binários (ficam em `data/acervo/`).
