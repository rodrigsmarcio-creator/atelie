# ATL-33 · FSRS e revisão do Ofício

Estado: aprovado em 2026-12-24 pela regra da rodada automática (D-089); o Márcio ainda não leu

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**.

## 1. Problema

O Gregor já diz o que foi provado, mas não sabe quando revisar. O contrato, a
biblioteca e as colunas do banco existem; faltam as regras e o comando que refaz a
memória a partir do histórico. O texto dos tickets deixa estes pontos em aberto:

1. **O dia do FSRS.** O `ts-fsrs` conta os dias em UTC, que vira às 21h de São
   Paulo, no meio do horário de estudo.
2. **Nota de cada tentativa.** Quem aplica o teto do cartão, e o que fazer com a
   tentativa que não vale.
3. **"Precisa revisar" sem prova.** Um texto do doc exige prova; a fórmula, não.
4. **Provas no `memory:rebuild`.** O ticket manda apagar e refazer; isso pode tirar
   uma prova conquistada.
5. **Datas no rebuild.** O que vai em `earned_at`, `created_at` e `updated_at`, e
   qual é o "agora".
6. **Seed.** Ele grava memória e provas escritas à mão, e tem de passar a usar a
   mesma conta, sem perder o "tudo ou nada".
7. **Gravação.** Tentativa registrada enquanto o comando roda.

**Pronto quando:** o Gregor agenda cada item pelo FSRS e liga "Precisa revisar" no
limiar de 0,9; `pnpm memory:rebuild` no seed não muda nenhuma linha; e a situação dos
8 Ofícios do seed continua a mesma.

## 2. O que foi verificado

- 1.1 `ts-fsrs` 5.4.2, `dist/index.mjs:227-241` e `:365`: o intervalo entre revisões é
  a diferença de datas em UTC. O `retrievability` não tem o problema: conta blocos
  de 24 horas (`:1662`).
- 1.2 Medido (primeiro acerto e outro 20 minutos depois): às 20h em São Paulo, a
  próxima revisão é em 2 dias; às 20h50, com a virada das 21h no meio, em **7 dias**.
  Ao contrário, estudar às 22h e no dia seguinte às 20h conta 0 dia.
- 1.3 O contrato aprovado é `schedule(card, grade, now)`, sem fuso (D-081). A regra
  geral é que o fuso entra como parâmetro (`docs/03-gregor.md:16`).
- 1.4 Data anterior à última revisão faz a biblioteca falhar (`Invalid delta_t`).
- 2.1 O teto da nota está no `docs/03-gregor.md`, seção 7, e em `params.ts`
  (`CARD_GRADE_CAP_*`). Entre os tickets abertos que falam de nota ou memória, nenhum
  diz quem o aplica.
- 2.2 O banco aceita cartão sem nota (`review_logs.grade` pode ser nulo) e a tabela
  nunca é corrigida.
- 3.1 "Vale para qualquer estado **com prova**" (`docs/03-gregor.md`, seção 1;
  glossário, "Precisa revisar"). A fórmula da seção 3 não fala de prova.
- 4.1 "Não perder prova conquistada" (`CLAUDE.md`; princípio 7 do doc). Reimportar
  muda `expected_seconds` e "não se aplica", e `params.ts` pode mudar: o recálculo
  usa os valores de hoje. O `planos/teste-duet-gregor.md` (dúvida 3) recomenda só
  acrescentar.
- 4.2 `evaluateProofs` já devolve só o que falta ao Ofício, na primeira tentativa que
  completou o critério. Só a Explicação depende da hora em que a nota chega
  (`docs/03-gregor.md`, seção 8).
- 5.1 `earned_at` da Explicação é o momento da importação da nota
  (`docs/04-dados.md`, `proofs`), que está em `imports.ran_at`.
- 6.1 Simulei o histórico do seed com o `ts-fsrs` real, com a referência às 12h, às
  00:02 e às 23:58 de São Paulo: todos os itens vistos do Redes 1 ficam vencidos
  (média 0,73) e nenhum dos outros Ofícios (médias de 0,946 a 0,985). O histórico
  **não precisa mudar**.
- 6.2 O seed grava o histórico num lote só, e um teste confere que uma falha no meio
  não deixa nada (`packages/db/src/seed.test.ts`, "parou %s").
- 7.1 A importação lê, calcula e grava num lote (`packages/db/src/import/run.ts`,
  antes do `db.batch`).
- 7.2 Fuso do usuário: chave `fuso_horario`, padrão `America/Sao_Paulo`
  (`docs/04-dados.md:343`).

## 3. Opções

### Item 1: o dia do FSRS

- **1A (recomendada):** `schedule(card, grade, now, timezone)`. O adaptador entrega à
  biblioteca o dia de calendário do fuso recebido e soma o intervalo devolvido ao
  `now` de verdade. A matemática continua toda na biblioteca. Muda o contrato da
  D-081 com um parâmetro a mais; ninguém chama a função ainda. `retrievability` fica
  igual. Risco médio: é a única conta nossa em volta do FSRS. Desfaz tirando o
  parâmetro. **Não é conflito com a D-081:** cumpre a regra do `CLAUDE.md` de que o dia
  é o de São Paulo (decisão do coordenador na revisão). Data anterior à última revisão
  falha, comparando os instantes reais, porque no mesmo dia a biblioteca não percebe.
- **1B:** aceitar o UTC. Mais simples, mas estudar à noite daria intervalos longos
  demais, sem aviso.

### Item 2: nota de cada tentativa

- **2A (recomendada):** `gradeOf(attempt) -> Grade | null`. Questão: 1 ou 3. Cartão: a
  nota dada, limitada pelo teto (2ª ou 3ª tentativa, no máximo Difícil; esgotou, só
  Errei; dissertativo, sem teto). O log guarda a nota como foi dada. `null` é "não
  agenda": solução vista ou cartão sem nota. Risco baixo.
- **2B:** teto na tela ou na rota. A regra ficaria fora do Gregor, e o rebuild
  confiaria em quem gravou.

Cartão sem nota não derruba o comando: o log não pode ser corrigido, e um só travaria
o rebuild para sempre. Quem impede que ele nasça é a rota (ATL-82).

### Item 3: "Precisa revisar" sem prova

- **3A (recomendada):** sem prova gravada, `needsReview` é `false`. Segue o glossário.
  Os itens vencidos desse Ofício continuam indo para a revisão pela data deles. Sem
  item com cartão, também `false`. Devolve só sim ou não, como no contrato; os motivos
  saem nos blocos da sessão (ATL-34). Risco baixo.
- **3B:** só a fórmula. Um Ofício apenas começado apareceria como "precisa revisar".

### Item 4: provas no rebuild

- **4A (recomendada):** `memory_states` é apagada e refeita; em `proofs`, o comando
  **só acrescenta** o que falta. Prova gravada fica como está, com a tentativa e a data
  dela. Contraria a letra do ticket ("apaga"), para cumprir a regra de não perder prova.
  Como prova gravada não sai mais, o comando **por padrão só lista** as que faltam e
  grava com `--apply`; a memória é refeita nos dois casos, em banco local ou remoto.
  Com a tabela vazia e `--apply`, refaz tudo, menos a prova de dimensão que a Jane
  marcou depois como "não se aplica": o cálculo a pula (D-083). Risco baixo.
- **4B:** apagar e refazer. Uma reimportação ou um ajuste de número tiraria provas.

Para a Explicação sair igual ao uso real, o cálculo é repetido em cada importação de
notas, em ordem, vendo só as notas que já tinham chegado, e uma vez no fim. As outras
provas não dependem disso (4.2).

### Item 5: datas

- **5A (recomendada):** o rebuild não olha o relógio. O "agora" é o último
  acontecimento do histórico (tentativa ou importação de nota). `created_at` e
  `updated_at` da memória são a primeira e a última revisão válida do item. `earned_at`
  é a data da tentativa e, na Explicação, a da importação da nota. Rodar duas vezes dá
  o mesmo resultado. Risco baixo.
- **5B:** usar a hora atual. O "exatamente o mesmo estado" do ticket ficaria impossível.

### Item 6: seed

- **6A (recomendada):** a conta fica numa função pura do `db`, que recebe histórico,
  notas, Ofícios e fuso e devolve as linhas. O comando a usa com o que leu do banco; o
  seed, com o histórico que montou, e grava tudo num lote só, como hoje. As marcas de
  prova escritas à mão saem do seed e viram a tabela esperada do teste (11 provas, com
  a tentativa): a conferência continua independente. O fuso do seed é o de
  `fuso_horario`, com o mesmo padrão do comando: senão o rebuild mudaria o que o seed
  gravou. Risco baixo.
- **6B:** o seed grava o histórico e depois chama o comando. São duas gravações: parar
  no meio deixaria um banco sem memória que o seed acha pronto.

### Item 7: gravação

- **7A (recomendada):** todas as leituras num lote e toda a gravação em outro. O de
  gravação **abre com uma guarda**: um comando que viola um CHECK se o número de
  tentativas ou de notas mudou desde a leitura. O lote inteiro é desfeito antes do
  DELETE, e o comando pede para rodar de novo. Inserção em partes, por causa do limite
  de parâmetros do SQLite. Risco baixo.
- **7B:** transação aberta da leitura à gravação. Trava o banco durante a conta e, no
  Turso, a transação tem limite de tempo.

O comando aceita banco remoto, ao contrário do seed: refazer o cache em produção é para
o que ele existe, e ele não toca no registro bruto. Nada será rodado em banco remoto
nesta rodada.

## 4. O que não fazer

- Reescrever fórmula do FSRS ou mudar os pesos e os passos curtos dele: ficam os
  padrões da versão, só com a meta de `RETENTION_TARGET`, e sem o sorteio de intervalo
  (`enable_fuzz` desligado), que quebraria o determinismo.
- Guardar recuperabilidade no banco.
- UPDATE ou DELETE em `review_logs`, `explanation_grades` ou `proofs`.
- Migration: nenhuma coluna muda.
- Gravar tentativa (`recordReview`, ATL-82), montar a fila de revisão (ATL-34) ou
  importar as notas da Jane. Esta última **não tem ticket**: o ATL-166, concluído, só
  definiu o formato do arquivo, e `runImport` ainda responde "não implementada". Eles vão reaproveitar o que nasce aqui.

## 5. Recomendado

As opções A: mantêm a regra num lugar só, não tiram prova e fazem o recálculo dar o
mesmo que o uso real.

**Subtarefas, em ordem** (já existem no Jira; um commit cada):

1. **ATL-94 · Adaptador do FSRS e "Precisa revisar"** (Opus).
   `memory/fsrs-adapter.ts` (`schedule`, `retrievability` e a versão do algoritmo, lida
   da própria biblioteca) e `memory/review.ts` (`gradeOf`, `needsReview`). Não depende
   de nada aberto.
2. **ATL-95 · `memory:rebuild`** (Opus). A função pura, o comando
   `rebuild-memory.ts`, a leitura do fuso em `queries/settings.ts`, a troca no seed e o
   `seed.json` exportado de novo. `evaluateProofs` passa a pedir do Ofício só o que usa
   (`proofs` e `notApplicable`); quem passa o Ofício inteiro não muda. Depende de: 1.

Contrato:

```ts
schedule(card: MemoryCard | null, grade: Grade, now: ISODate, timezone: string) -> MemoryCard
retrievability(card: MemoryCard, now: ISODate) -> 0..1
gradeOf(attempt) -> Grade | null   // null = não agenda
needsReview(skill, memory, now) -> boolean
```

No fim, uma validação independente (D-086).

## 6. Impacto em docs e testes

- **ATL-94:** `docs/03-gregor.md` seção 3, skill `atelie-gregor` (contrato) e
  `docs/06-decisoes.md` (D-090: fuso no `schedule`, teto no `gradeOf`, marcador só com
  prova).
- **ATL-95:** `docs/03-gregor.md` seção 8, `docs/04-dados.md` (`proofs`,
  `memory_states`, Seed), `CLAUDE.md` (o comando também refaz `proofs`), skill
  `atelie-dados` e `docs/06-decisoes.md` (D-091: só acrescenta prova, sem relógio, seed
  calculado; refina a D-080, e `--apply`).
- **Jira:** anotar no ATL-82 o fuso no `schedule` e que cartão exige nota.
- **Testes que mudam de propósito:** no `seed.test.ts`, "memória: vencimento é a última
  revisão mais o intervalo" (supunha valores à mão), a comparação das provas e a
  montagem do histórico, que passa a ser a do `db`.
- **Testes novos no ATL-94**, com datas fixas e sem importar `ts-fsrs`:
  - `schedule`: primeira revisão com cada nota; acertos seguidos aumentam o intervalo;
    erro o derruba e soma um lapso; os mesmos 20 minutos às 20h e às 20h50 de São Paulo
    dão o mesmo intervalo; 22h e 20h do dia seguinte contam um dia; outro fuso; data
    anterior à última revisão falha; ida e volta por JSON; determinismo.
  - `retrievability`: 1 logo após revisar, cai com os dias, e perto da meta no
    vencimento.
  - `gradeOf`: questão certa e errada; cartão na 1ª, 2ª e 3ª tentativa, esgotado e
    dissertativo; nota menor que o teto; solução vista; cartão sem nota.
  - `needsReview`: logo acima e logo abaixo da meta; sem cartão nenhum; item sem cartão
    fora da média; item de outro Ofício ignorado; sem prova.
- **Testes novos no ATL-95:**
  - no seed, rodar o comando não muda nenhuma tabela, nem `review_logs`;
  - com `memory_states` e `proofs` vazias, volta tudo igual; com memória estragada, é
    corrigida;
  - prova conquistada antes de um erro posterior continua saindo;
  - prova gravada que o histórico de hoje não daria continua gravada;
  - duas Explicações com a segunda avaliada antes: aponta a segunda, na data da
    importação dela;
  - solução vista não cria memória; item arquivado mantém a dele; banco vazio não
    falha; datas iguais desempatam por ID; o fuso vem de `settings`, e valor inválido é
    recusado com mensagem;
  - histórico curto escrito à mão (cartão na 2ª tentativa com nota 4, erro, solução
    vista): a linha inteira da memória é a do encadeamento de `schedule` com o teto;
  - tentativa que entra no meio dispara a guarda e o banco fica intacto; falha no meio
    não grava nada; sem `--apply`, a prova é listada e não gravada;
  - `needsReview` nos 8 Ofícios do fixture: só o Redes 1;
  - comando: sem `DATABASE_URL`, sem tabelas, sucesso com as contagens;
  - seed: a situação de cada Ofício, só o Redes 1 vencido e as 11 provas esperadas, nas
    4 referências de hora.

## Revisão (2026-12-24)

Revisores: 2. Veredito: corrigir antes. Nada bloqueia. Corrigido.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| A contagem no fim do lote não desfaz nada | importante | Guarda no começo do lote e leituras num lote só, na 7A |
| Prova gravada é irreversível, e o comando pode rodar em produção | importante | Lista por padrão e grava com `--apply`, na 4A |
| Os testes de valores da memória do seed saíam sem nada no lugar | importante | Teste com histórico curto escrito à mão |
| O fuso muda o contrato da D-081 | importante | Não é conflito; motivo na 1A e na D-090, anotado no Jira |
| Data anterior no mesmo dia passaria despercebida | menor | Comparação dos instantes reais, com teste |
| Teste dos 8 Ofícios dependia do ATL-95 | menor | Passou para o ATL-95 |
| "Refaz tudo" tem exceção | menor | Escrita na 4A |
| O seed e o comando poderiam usar fusos diferentes | menor | Mesmo `fuso_horario`, na 6A |
| O ATL-166 não importa as notas | menor | Sem ticket; escrito na seção 4 |
