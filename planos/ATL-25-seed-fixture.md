# ATL-25 · Seed e fixture compartilhado

Estado: aprovado em 2026-12-23

Escolhas do Márcio: 1A, 2A, 3A, 4A, 5A, 6A, 7A e 8A.

## 1. Problema

1. **Conteúdo fictício.** Não há matéria, Ofício nem item para desenvolver as
   telas e o Gregor. O ticket pede um arquivo só, em `imports/`.
2. **Tamanho do conteúdo.** O ticket pede 10 itens por Ofício e, ao mesmo tempo,
   um Ofício Dominado nas 5 dimensões.
3. **Repetir o seed.** O ticket manda limpar o banco de dev antes de semear.
4. **Datas.** O cenário precisa de itens vencidos "hoje" e de ofensiva em
   andamento, e o fixture precisa ser sempre igual.
5. **Provas e revisão sem Gregor.** O seed precisa de `proofs` e
   `memory_states`, mas o Gregor ainda não calcula nada.
6. **Fixture do core.** O `seed.json` tem o formato `StateSnapshot`, que ainda
   não existe em código.

**Pronto quando:** `pnpm db:migrate` e `pnpm db:seed` criam o cenário num banco
local vazio, rodar o seed de novo não muda nada, e o
`packages/core/test/fixtures/seed.json` está no Git com um teste de forma verde.

## 2. O que foi verificado

- 1.1 `imports/*` está fora do Git (`.gitignore:12`), pela D-053.
- 1.2 Cada arquivo de conteúdo traz uma matéria só
  (`packages/db/src/import/schema.ts:284`).
- 1.3 `runImport` recebe `now` e `newId` por parâmetro, então a importação pode
  ser determinística (`packages/db/src/import/run.ts:25-32`).
- 2.1 Para fechar as dimensões, o Ofício precisa de 4 itens conceituais, 12 de
  fluência, 5 problemas e 1 explicação, 22 no total
  (`docs/09-schema-importacao.md`, "Mínimos por Ofício").
- 2.2 Ofício com 3 a 7 itens, ou abaixo dos mínimos, só recebe aviso, não erro
  (`docs/09-schema-importacao.md`, validação 8).
- 3.1 `review_logs` não aceita UPDATE nem DELETE (`docs/04-dados.md`, seção da
  tabela; `CLAUDE.md`, "O que não fazer").
- 3.2 Reimportar grava outra linha em `imports` (`run.ts:310`): só o upsert não
  basta para "rodar 2x sem duplicar".
- 3.3 O banco local já tem 1 linha em `settings` e nenhuma de conteúdo ou
  histórico (contado em 2026-12-23, numa cópia).
- 4.1 A ofensiva conta o dia no fuso do usuário e aceita a sequência que
  terminou ontem (`docs/03-gregor.md`, seção 6).
- 5.1 O `packages/core/src/index.ts` só tem `export {}`. As provas vêm no ATL-93,
  o adaptador do FSRS no ATL-94 e o `memory:rebuild` no ATL-95, todos A fazer.
- 5.2 A importação de notas da Jane ainda não existe (`run.ts:319-325`), e
  `explanation_grades.import_id` é obrigatório (`docs/04-dados.md`).
- 6.1 Os tipos do core são o ATL-89 (história ATL-31), A fazer. As dependências
  dele, ATL-14 e ATL-61, estão concluídas.
- 6.2 O `Dockerfile.test` copia pasta por pasta: de `packages/db` só `src` e
  `drizzle`, de `packages/core` só `src` (linhas 30 a 37). Arquivo fora delas não
  existe no check `Testes`.
- 6.3 Teste em `packages/core/test/` reprova no lint, porque o
  `packages/core/tsconfig.json` só inclui `src` (rodado em 2026-12-23).
- 6.4 O Prettier junta listas curtas que o `JSON.stringify` quebra em linhas:
  o fixture gerado reprovaria no `pnpm lint` (rodado em 2026-12-23).

- 6.5 O JSON importado vira `string` onde o tipo pede uma lista fechada, e o core
  não tem `@types/node` para ler arquivo: o teste de forma confere os campos em
  execução, sem se apoiar no tipo.

**Em aberto, para o plano da ATL-31** (tipos do `docs/03-gregor.md`; decisão 7):

- `MemoryCard`: quem cria, com que campos, e que valor tem no item nunca visto.
- `MemoryItem` não tem a `category`, que monta a rodada de problemas.
- `SkillState` não tem o nome (usado nos motivos), o "não se aplica" nem o
  `depth` da ordenação.
- `Attempt` não tem a tentativa usada nem o texto escrito, de que o XP do cartão
  depende.
- Se o histórico que as provas usam entra no `StateSnapshot` ou vai à parte.

## 3. Opções

### Item 1: onde fica o conteúdo

- **1A (escolhida):** `packages/db/seed/calculo.json` e `redes.json`, no Git,
  gravados pela função de importação. Risco baixo: é conteúdo inventado. Desfaz
  apagando a pasta.
- **1B:** abrir exceção no `.gitignore` para `imports/seed-dev.json`. Mistura
  fictício com real numa pasta que existe para ficar fora do Git, e um arquivo
  só não comporta duas matérias.

### Item 2: quantos itens

- **2A (escolhida):** cerca de 25 itens no Dominado (22 exercícios e cartões) e
  10 em cada um dos outros sete. Os avisos do validador nesses sete são
  esperados. Risco baixo.
- **2B:** 10 em todos, marcando dimensões como "não se aplica" no Dominado.
  Deixa de testar o caso das 5 dimensões, que o `docs/04-dados.md` pede.

### Item 3: repetir o seed

- **3A (escolhida):** o seed nunca apaga. Só aceita `DATABASE_URL` começando com
  `file:` e decide pelo que encontra:
  1. sem as tabelas: recusa e pede `pnpm db:migrate`;
  2. histórico do seed presente: avisa e sai com sucesso, sem gravar;
  3. qualquer linha que não seja do seed, em qualquer tabela do schema menos
     `settings`: recusa;
  4. vazio, ou só com matéria do seed (execução que parou no meio): continua,
     pulando a matéria que já entrou.

  Os IDs do seed são fixos: no conteúdo, no histórico (que entra num lote só) e
  nas linhas de `imports`, com um `newId` fixo por arquivo passado ao
  `runImport`. Dois seeds ao mesmo tempo não duplicam: o segundo falha na chave
  primária e o lote dele é desfeito. É pelo ID que o seed reconhece o que é dele.
  `file:` sem caminho e `file::memory:` também são recusados, porque abrem um
  banco que some. Essa trava fica no comando, não na função que o export usa.

  Para refazer, o Márcio fecha o `pnpm dev` (no Windows ele prende o arquivo) e
  apaga o arquivo do banco, o que leva junto as configurações salvas. Risco
  baixo. Cobre a parte do seed no ATL-151.
- **3B:** limpar as tabelas, como no ticket. Apaga `review_logs` e pode levar
  conteúdo real junto.

### Item 4: datas

- **4A (escolhida):** a data de referência é parâmetro. O comando usa a hora
  atual; o fixture usa uma data fixa. As datas saem de "dias antes da
  referência", no fuso `America/Sao_Paulo`, com hora local fixa no meio do dia. Só
  a última tentativa é relativa, minutos antes da referência, e nenhuma cai no
  futuro. O cenário envelhece: sem estudar, a
  ofensiva zera em até dois dias, e aí é preciso refazer o banco. Risco médio:
  virada do dia; há teste para isso.
- **4B:** data fixa sempre. A ofensiva apareceria quebrada ao abrir o app.

### Item 5: provas e revisão

- **5A (escolhida):** valores escritos à mão, sem imitar o FSRS. No
  `memory_states`, a estabilidade é igual ao intervalo e o vencimento é a última
  revisão mais o intervalo. A nota da Jane entra direto em `explanation_grades`,
  com a linha de `imports` dela. O histórico segue os critérios da seção 9 do
  `docs/03-gregor.md` e estas regras, medidas com o `ts-fsrs` 5.4.2, para a
  situação dos Ofícios sobreviver ao rebuild:
  - fora do Redes 1, todo item visto tem pelo menos dois acertos espaçados. Um
    acerto único vence em minutos e, 4 dias depois, está em 0,86, abaixo da meta
    de 0,9; acertos há 18 e 10 dias ficam em 0,946;
  - o erro recente do Cálculo 4 é seguido de acerto. Sem ele, o item fica vencido
    (0,84); com acertos há 16 e 8 dias, erro há 4 e acerto há 1, vai a 0,98;
  - cada prova é conferida com o histórico **até a tentativa que a conquistou**,
    porque repetir itens depois muda a janela da Fluência;
  - os 5 problemas só se repetem depois da rodada, sem `round_id`;
  - a Explicação tem duas tentativas, as duas com nota;
  - o acerto da Autonomia tem raciocínio escrito com 15 caracteres ou mais, porque
    `FAST_ANSWER_MS` ainda não tem valor.

  Risco médio: só o ATL-93 e o ATL-95 confirmam que tudo bate com o Gregor. Desfaz
  trocando pelo rebuild, já previsto no ATL-95.
- **5B:** adiantar o ATL-93 e o ATL-94. Inverte a ordem: o ATL-33 depende deste.

### Item 6: fixture

- **6A (escolhida):** fazer o ATL-89 antes do ATL-77. O export semeia um banco
  em memória com a data fixa, monta o `StateSnapshot` e grava o JSON; não lê o
  banco de dev. A montagem é a consulta `packages/db/src/queries/snapshot.ts`,
  que recebe `now` e `timezone` e que a rota `/api/session` (ATL-81) reaproveita.
  Linhas ordenadas por ID, e tentativas por data e ID. Nenhum campo vem do
  relógio, então `created_at` e `updated_at` ficam fora. Risco baixo.
- **6B:** criar tipos provisórios no ATL-77. O ATL-89 os refaria.

### Decisão 7: como fechar os tipos antes do ATL-77

O ATL-89 é da ATL-31, que tem duas subtarefas e mexe no Gregor. Pela D-078, ela
tem plano e revisão próprios, e as lacunas da seção 2 são escolhas de contrato.

- **7A (escolhida):** fazer o plano da ATL-31 antes do ATL-89 e fechar os tipos
  nele. Levar para lá a sugestão de o ATL-89 criar o `MemoryCard` em `types.ts`,
  sem importar `ts-fsrs`, e de só o adaptador interpretar os campos. O ATL-179 e
  o ATL-76 não esperam por isso. Risco baixo; o ATL-77 demora mais.
- **7B:** decidir os tipos dentro do ATL-89, sem plano. Mais rápido, mas o fixture
  pode ter de ser refeito, e contraria a D-078.

### Decisão 8: tamanho do ATL-76

- **8A (escolhida):** criar uma subtarefa só para o conteúdo (cerca de 95
  itens) e deixar no ATL-76 o comando e o histórico. Dois PRs menores.
- **8B:** manter tudo no ATL-76. Um PR grande, difícil de revisar.

## 4. O que não fazer

- `DELETE` em `review_logs`, nem no banco de dev.
- `INSERT` direto em `skills`, `skill_prereqs` ou `items`: só pela importação.
- Fórmula do FSRS à mão, ou `ts-fsrs` importado fora do adaptador.
- Copiar questão de livro ou curso: os itens são escritos para o seed.
- Exportar o fixture do banco de dev: o arquivo mudaria a cada execução.

## 5. Recomendado

As opções A: respeitam o histórico que só cresce, a importação como única porta
de conteúdo e o core puro.

**Cenário.** Os cinco estados do Gregor aparecem:

| Ofício | Pré-requisitos | Situação |
|---|---|---|
| Cálculo 1 | nenhum | Dominado, 5 dimensões |
| Cálculo 2 e 3 (os dois ramos) | Cálculo 1 | Liberados |
| Cálculo 4 (a junção) | Cálculo 2 e 3 | Em prática, com erro recente |
| Cálculo 5 | Cálculo 4 | Bloqueado |
| Redes 1 | nenhum | Em prática (só Autonomia), Precisa revisar |
| Redes 2 | nenhum | Disponível |
| Redes 3 | Redes 1 | Bloqueado |

Todos os itens já vistos do Redes 1 estão vencidos, exercícios e cartões; nos
outros Ofícios nenhum está, para o "Precisa revisar" não aparecer por acidente.
Um Ofício só recebe tentativa depois que os pré-requisitos dele foram liberados.

**Conteúdo por Ofício.** É o contrato entre o ATL-179 e o ATL-76:

| Ofício | Exercícios | Cartões |
|---|---|---|
| Cálculo 1 | 22: 4 conceituais (um de cada evidência), 12 de fluência, 5 problemas (2, 2 e 1) e 1 de explicação | 3 |
| Cálculo 2 e Cálculo 3, cada um | 7: 4 conceituais (um de cada evidência) e 3 gerais | 3 |
| Os outros cinco, cada um | 7 gerais | 3 |

Total: 95 itens. O ID de cada um é fixo e diz a matéria, o Ofício e a posição.

**Subtarefas, em ordem:**

1. **ATL-179 · [Dados] Conteúdo fictício do seed** (Opus: escrever questões é
   geração de conteúdo). Os dois arquivos em `packages/db/seed/`, a cópia da pasta
   no `Dockerfile.test` e o teste que os confere. Depende de: ATL-24, concluído.
2. **ATL-76 · Seed de desenvolvimento pela importação** (Sonnet). O
   `packages/db/src/seed.ts`, o histórico e o `pnpm db:seed`. Depende de: 1.
3. **ATL-89 · types.ts e params.ts** (Opus, da história ATL-31). Fica fora do
   ATL-25; está aqui pela ordem. Não depende de 1 nem de 2, e só começa com o
   plano da ATL-31 aprovado.
4. **ATL-77 · Exportar o fixture para o core** (Sonnet). A consulta que monta o
   `StateSnapshot`, o `pnpm db:export-fixture` e os testes. Depende de: ATL-76 e
   ATL-89.

O plano sobe no PR do ATL-179.

No fim, uma validação independente antes de concluir a história (D-078).

## 6. Impacto em docs e testes

- **ATL-179:** `docs/01-arquitetura.md` (a pasta `packages/db/seed/`),
  `docs/06-decisoes.md` (local e tamanho do conteúdo) e `Dockerfile.test` (copia
  `packages/db/seed`).
- **ATL-76:** `docs/04-dados.md` (seção Seed), a skill `atelie-dados` (seção
  Seeds), `docs/06-decisoes.md` e a exceção no `docs/01-arquitetura.md`: só em
  banco local, o seed grava direto em `review_logs`, `proofs`, `memory_states`,
  `explanation_grades` e na linha de `imports` da nota.
- **ATL-77:** `CLAUDE.md` (comando novo), `docs/04-dados.md` (de onde sai o
  fixture), `docs/03-gregor.md` seção 11 (o teste fica em `src`),
  `Dockerfile.test` (copia `packages/core/test`) e `.prettierignore` (o
  `seed.json`).
- **Jira:** textos do ATL-25, ATL-76 e ATL-77 corrigidos, e anotado em:
  - ATL-31, ATL-89 e ATL-94: os tipos e o `MemoryCard` saem do plano da ATL-31;
  - ATL-81: a consulta `snapshot.ts` já vem do ATL-77;
  - ATL-95: ajustar o histórico se a situação de algum Ofício mudar e exportar o
    fixture de novo;
  - ATL-151: a parte do seed já foi feita.
- **Testes que quebram:** nenhum; hoje `db:seed` só imprime "a implementar".
- **Testes novos no ATL-179:** os dois arquivos passam sem erro, e cada
  Ofício tem o conteúdo da tabela da seção 5.
- **Testes novos no ATL-76:** cada recusa da opção 3A; segunda execução não muda
  a contagem de nenhuma tabela; execução interrompida é retomada; a situação de
  cada Ofício da tabela; o histórico cumpre os critérios da seção 9 do
  `docs/03-gregor.md` (dias, mínimo por dia, evidências, rodada, rubrica,
  raciocínio escrito) e as regras da 5A, e não só a tabela `proofs`; só o Redes 1
  tem itens vencidos; nenhuma tentativa no futuro; ofensiva em dias seguidos.
  Provas e ofensiva também com referência às 23:58 e às 00:02 em São Paulo.
- **Testes novos no ATL-77:** em `packages/core/src`, o fixture tem a forma do
  `StateSnapshot`; em `packages/db/src`, exportar de novo dá um arquivo idêntico
  ao do Git.

## Revisão (2026-12-23)

Primeira rodada. Revisores: 4. Veredito: corrigir antes.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| O Docker de testes não copia as pastas novas | bloqueia | Corrigido nas seções 2, 5 e 6 |
| Teste em `packages/core/test` reprova no lint | bloqueia | O teste vai para `src`; só o JSON fica em `test/fixtures` |
| Falta o tipo `MemoryCard` para o ATL-77 | bloqueia | Virou a decisão 7, refeita na segunda rodada |
| O fixture gerado reprova no Prettier | importante | `seed.json` no `.prettierignore` |
| IDs e regras de detecção vagos: dois seeds duplicariam | importante | IDs fixos e regras em ordem na 3A |
| "Precisa revisar" em Ofício errado | importante | Só o Redes 1 tem itens vencidos |
| O histórico pode mudar de situação no rebuild | importante | Itens repetidos com espaço; ajuste previsto no ATL-95 |
| Nenhum teste compara o histórico com os critérios | importante | Teste novo no ATL-76 |
| Montagem do `StateSnapshot` seria duplicada no ATL-81 | importante | Consulta compartilhada na 6A |
| Faltavam lacunas de tipos para o ATL-89 | importante | Somadas ao "Em aberto" |
| ATL-76 grande para um commit | importante | Virou a decisão 8 |
| A ofensiva do seed zera em pouco tempo | importante | Última tentativa minutos antes; limite escrito na 4A |
| Retomada, `file:` em memória, banco sem tabelas, ordem das linhas | menor | Corrigidos na 3A e na 6A |
| Docs esquecidos, exceção às portas únicas, validação final | menor | Somados às seções 5 e 6 |

## Segunda revisão (2026-12-23)

Revisores: 4, sobre o plano já corrigido. Nada bloqueia. Veredito: pode seguir,
com as decisões 7 e 8 respondidas.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| O conteúdo não dizia as dimensões de cada Ofício: Cálculo 2 e 3 poderiam nunca ficar Liberados | importante | Tabela de conteúdo na seção 5, com teste |
| O ATL-89 é de outra história, que exige plano próprio | importante | Decisão 7 refeita |
| Lacunas de tipos incompletas (`category`, nome, item nunca visto) | importante | Lista da seção 2 refeita |
| Repetir itens mudaria a Fluência e deixaria Explicação sem nota | importante | Regras do histórico na 5A |
| Erro recente deixaria item vencido no Cálculo 4 | importante | Acerto depois do erro, na 5A |
| `FAST_ANSWER_MS` ainda não tem valor | importante | Autonomia com raciocínio escrito |
| Teste de forma no core não compilaria importando o JSON com tipo | importante | Conferência em execução, seção 2 (6.5) |
| ATL-81, ATL-94 e ATL-95 ficariam com texto contraditório | importante | Somados à lista do Jira |
| Exceção às portas únicas citava só parte das tabelas | importante | As cinco tabelas na seção 6 |
| `newId` aleatório duplicaria `imports`; tabela interna das migrations faria o seed recusar banco vazio | menor | Corrigidos na 3A |
| Virada da meia-noite nas provas; datas do relógio no fixture | menor | Corrigidos na 4A e na 6A |
| Docs e `.prettierignore` sem dono, modelo do conteúdo, branch do plano | menor | Um dono por item; conteúdo no Opus |
