# ATL-31 · Tipos, params.ts e pureza do core

Estado: aprovado em 2026-12-23

Escolhas do Márcio: 1A, 2A, 3A, 4A, 5A, 6A, 7A, 8A e 9A. O que está marcado com
"(novo)" apareceu na pesquisa e na revisão deste plano.

## 1. Problema

1. **`MemoryCard`.** O doc usa o tipo e não o define: quem cria, com que campos
   e que valor tem no item nunca visto.
2. **Campos que faltam.** `MemoryItem`, `SkillState` e `Attempt` não têm dados de
   que a sessão, os motivos e o XP dependem.
3. **Histórico das provas.** `evaluateProofs` recebe um `ReviewHistory` que
   ninguém definiu.
4. **Números sem lugar.** A lista da seção 10 do `docs/03-gregor.md` não tem todos
   os números que as regras usam.
5. **Lugar dos testes.** O doc diz `packages/core/test`; o lint reprova.
6. **Contratos diferentes** entre o doc e a skill `atelie-gregor`.
7. **Pureza.** Hoje o lint do core só barra `db` e `web`: relógio e sorteio passam.
8. **Teste que não testa (novo).** O comando de teste escrito nos tickets do
   Gregor termina com sucesso sem rodar nada.
9. **XP do acerto rápido (novo).** A D-042 e o doc dizem coisas diferentes.

**Pronto quando:** os tipos e os números estão em `packages/core/src`, iguais ao
`docs/03-gregor.md`; `Date.now()`, `new Date()` sem argumento ou `Math.random()`
no core quebram o `pnpm lint`; e há um helper de determinismo testado.

## 2. O que foi verificado

- 1.1 As colunas do `memory_states` são o `Card` do `ts-fsrs` 5.4.2 sem o
  `elapsed_days` (`docs/04-dados.md:241-259`, D-062). Na biblioteca as datas são
  `Date`; no banco, texto ISO.
- 1.2 Só tentativa válida agenda memória (`docs/03-gregor.md:408-411`). Item visto
  só com a solução aberta não tem linha em `memory_states`, mas já não é inédito.
- 1.3 `schedule` só aceita `MemoryCard` (`:192`): ninguém cria o primeiro.
- 2.1 A rodada de problemas é montada pela `category` com itens inéditos
  (`docs/03-gregor.md:445-449`).
- 2.2 A ordenação usa o `depth` (`:231`), o motivo usa o nome do Ofício (`:282`) e
  a confiança usa o "não se aplica" (`:125`).
- 2.3 O XP do cartão vem da tentativa ou do mínimo escrito (`:338-347`), gravados
  em `review_logs.attempt` e `response` (`docs/04-dados.md:179-181`).
- 2.4 Uma tentativa pode conquistar duas provas (`:441-444`), e cada prova vale 40
  XP. Com `proofEarned: boolean` (`:73`), a segunda não daria XP.
- 3.1 As provas leem tempo de resposta, raciocínio, dimensão, evidência,
  categoria, tempo esperado, rodada e notas da Jane (`docs/03-gregor.md:431-437`
  e `:445-449`).
- 3.2 Conceitual e Fluência contam dias no fuso do usuário
  (`docs/04-dados.md:189-192`), e a assinatura de `evaluateProofs` não recebe fuso.
- 3.3 `proofs.review_log_id` é obrigatório e aponta a tentativa que completou o
  critério (`docs/04-dados.md:231`), mas `evaluateProofs` só devolve o tipo da
  prova. Com duas explicações avaliadas no mesmo arquivo de notas, o `db` teria de
  refazer a regra para saber qual foi.
- 4.1 `FAST_ANSWER_MS` vale 3.000 ms (`docs/02-ciencia.md:100`, D-042) e
  `CARD_WRITTEN_MIN_CHARS`, 20 (D-043). O `docs/03-gregor.md` não traz os valores.
- 4.2 Fora da lista: composição da rodada (2, 2 e 1), mínimos por critério da
  rubrica (2, 2, 1, 1 e 0), nota FSRS da questão (1 ou 3), tentativas do cartão (3)
  e teto da nota por tentativa (`docs/03-gregor.md:202-203`, `:330-336`,
  `:436-437`).
- 4.3 `DaySession.params` só aceita número, texto e booleano (`:109`), mas a
  cópia inclui valores compostos, como `BLOCK_MINUTES_FULL` (`:264`).
- 4.4 O XP da D-038 pela nota foi trocado pela tentativa na D-043. O texto do
  ATL-100 ainda descreve o antigo.
- 4.5 XP e nível não têm base científica (`:317`): não há C-xx para citar.
- 5.1 O `tsconfig.json` do core só inclui `src`, e a D-031 manda pôr o teste ao
  lado do código.
- 6.1 A skill omite `applicable` em `mastery` (`docs/03-gregor.md:122`). O doc
  escreve `isUnlocked`, `unlocksCount` e `precisaRevisar` só com o Ofício (`:169`,
  `:181`, `:210`), sem os outros dados de que precisam; a skill e os tickets os
  recebem.
- 6.2 O `docs/01-arquitetura.md:104-119` repete um resumo dos tipos.
- 7.1 Medido em 2026-12-23 com um arquivo de sonda, fora do repositório: hoje só o
  import de `@atelie/db` é barrado. `Date.now()`, `new Date()`, `Date()` e
  `Math.random()` passam no lint e no compilador.
- 7.2 Medido: um segundo bloco com `no-restricted-imports` **substitui** o
  primeiro, e o import de `@atelie/db` passa a ser aceito.
- 7.3 Medido: com as regras da 7A, 17 usos proibidos são barrados e nenhum dos
  permitidos é: `new Date(iso)`, `Date.parse`, `getUTCDate`, `Intl` com data,
  `vitest` e arquivos do core chamados `path`, `util` ou `events`.
- 7.4 Medido: `process`, `crypto`, `performance`, `fetch` e `node:fs` já falham no
  `tsc` do core, que não tem os tipos do Node nem do navegador. O
  `structuredClone` também.
- 7.5 `getDate()` e parecidos usam o fuso da máquina, e
  `Intl.DateTimeFormat(...).format()` sem argumento usa a hora atual. Rodar duas
  vezes seguidas não revela nenhum dos dois.
- 7.6 O ATL-94 já pede a regra "só o adaptador importa `ts-fsrs`".
- 8.1 Medido: `pnpm -F core test` sai com código 0 e nenhuma saída, porque o
  `packages/core/package.json` não tem o script `test`. Os tickets ATL-91 a
  ATL-94 e ATL-96 a ATL-100 usam esse comando.
- 8.2 Medido na pasta do pacote:
  `vitest run --root ../.. --project core --coverage.enabled=false` roda só os
  testes do core. Sem `--root` falha, porque a configuração fica na raiz.
- 9.1 Pela D-042, acerto abaixo de 3 s sem 15 caracteres de raciocínio fica "sem
  prova e sem XP" na prova Autonomia. A seção 7 do `docs/03-gregor.md` dá 10 XP a
  todo acerto válido. A D-043 refez as provas sem falar desse XP.
- 9.2 Na Fluência a rapidez é o esperado (`docs/02-ciencia.md:94-97`).

## 3. Opções

### Item 1: `MemoryCard`

- **1A (escolhida):** o ATL-89 cria o tipo em `types.ts`, sem importar
  `ts-fsrs`, com os campos do `memory_states` em camelCase e datas ISO:
  `dueAt`, `stability`, `difficulty`, `scheduledDays`, `learningSteps`, `reps`,
  `lapses`, `state` e `lastReviewAt`. Nenhum é nulo: a linha só nasce depois de uma
  revisão. Só o adaptador interpreta esses campos.
  - Em `MemoryItem`, `card` é `MemoryCard | null`; `null` quer dizer sem revisão
    agendada.
  - A data de revisão fica só em `card.dueAt` (novo): em dois lugares, elas
    poderiam discordar.
  - `schedule` aceita `null` como primeira revisão e devolve o `MemoryCard`
    (novo). A média do "Precisa revisar" usa só itens com cartão.
  - **Inédito** é outra coisa: item sem nenhuma tentativa (1.2).

  Risco baixo; desfaz mudando o tipo e o fixture.
- **1B:** o ATL-94 cria o tipo no adaptador. O ATL-77 precisaria dele antes.

### Item 2: campos que faltam

- **2A (escolhida):**
  - `MemoryItem`: `category`;
  - `SkillState`: `name`, `depth` e `notApplicable` (só `fluencia`, `problemas` e
    `explicacao`);
  - `Attempt`: `skillId`, `itemId`, `cardTry` (1 a 3; `null` em exercício e em
    cartão dissertativo) e `writtenChars` (tamanho do texto sem espaços nas
    pontas; 0 se não escreveu);
  - `Attempt.proofEarned` vira `proofsEarned: ProofKind[]` (novo, 2.4).

  O texto em si não entra: o Gregor só precisa do tamanho, e o snapshot leva todas
  as tentativas. Risco baixo.
- **2B:** cada ticket acrescenta o que precisar. O fixture seria refeito várias
  vezes.

### Item 3: histórico das provas

- **3A (escolhida):** `ReviewHistory` à parte, só com o histórico de um Ofício.
  Cada linha traz o ID da tentativa, item, data, acerto, solução vista, tempo de
  resposta, tamanho do raciocínio, rodada, marcação do item (tipo, dimensão,
  evidência, categoria, tempo esperado) e as 5 notas da Jane, ou `null`. O fuso
  entra como parâmetro, como na ofensiva, e a resposta diz qual tentativa
  conquistou cada prova (novo):
  `evaluateProofs(skill, history, now, timezone) -> { kind, reviewLogId }[]`.
  Se mais de uma serve, vale a primeira que completou o critério. Risco baixo.
- **3B:** tudo no `StateSnapshot`. A sessão do dia carregaria dados que não usa.

### Item 4: números

- **4A (escolhida):** todos em `params.ts`, inclusive os do 4.2, com os valores
  da D-043 onde ela mudou a D-038. Cada um diz HIPÓTESE ou EVIDÊNCIA e cita o C-xx;
  onde não há C-xx, cita a decisão. `DaySession.params` passa a aceitar também
  lista e objeto de números, só de leitura (novo). Risco baixo.
- **4B:** só a lista atual. Sobrariam números no meio da lógica, o que o
  princípio 4 proíbe.

### Item 5: lugar dos testes

- **5A (escolhida):** ao lado do código, em `src`; o doc é corrigido. O JSON do
  ATL-77 continua em `packages/core/test/fixtures`. Risco baixo.
- **5B:** incluir `test` no `tsconfig.json`. Contraria a D-031.

### Item 6: contratos

- **6A (escolhida):** as mesmas assinaturas no doc e na skill: `mastery` com
  `applicable`, `isUnlocked(skill, all)`, `unlocksCount(skill, all)` e
  `needsReview(skill, memory, now)`. Risco baixo.
- **6B:** corrigir em cada ticket. Até lá, dois contratos.

### Item 7: pureza

- **7A (escolhida):** ampliar o bloco do core que já existe, sem criar outro
  com a mesma regra. Barra:
  - imports de `db`, `web`, `ts-fsrs` e de todos os módulos do Node, com e sem
    `node:`. Os nomes sem prefixo são barrados pelo nome exato, para não atingir
    arquivos do próprio core;
  - `Date.now`, `Date()` sem `new`, `new Date` que não receba exatamente um
    argumento e `Math.random`;
  - `process`, `crypto`, `performance`, `fetch` e `globalThis`;
  - o que depende da máquina (novo, 7.5): `getDate`, `getDay`, `getHours`,
    `getMinutes`, `getMonth`, `getFullYear`, `getTimezoneOffset`,
    `toLocale*String`, `localeCompare`, e `format()` ou `formatToParts()` sem
    argumento.

  `memory/fsrs-adapter.ts` ganha um bloco próprio, com a mesma lista de imports
  menos o `ts-fsrs`; as duas saem de uma constante só. A regra vale também para os
  testes do core. Um apelido (`const D = Date`) ainda escapa: é limite aceito.
  Risco baixo.
- **7B:** só o que o ticket lista. A virada do dia poderia mudar entre o PC e o
  servidor sem nenhum aviso.

O helper `expectDeterministic(fn, input)` fica em
`packages/core/src/testing/expect-deterministic.ts` e **não** sai no `index.ts`,
porque importa o Vitest. Roda duas vezes, cada uma com uma cópia da entrada feita
por JSON, e compara as saídas. Também falha se `fn` alterar a entrada (novo). Com
sorteio, `fn` cria o gerador com semente dentro dela. Ele não pega relógio nem
empate sem critério: o primeiro é do lint; o segundo, dos testes de ordenação, com
a entrada embaralhada.

### Decisão 8: comando de teste do core (novo)

- **8A (escolhida):** o ATL-90 cria o script `test` em `packages/core`, com o
  comando do 8.2. O limite de cobertura continua no `pnpm test`, que o CI roda. Só
  o ATL-98, que pede cobertura, troca o comando para `pnpm test`. Refina a D-031.
  Risco baixo.
- **8B:** trocar o comando em nove tickets. Mais trabalho, e o comando antigo
  continuaria passando em silêncio.

### Decisão 9: XP do acerto rápido sem raciocínio (novo)

- **9A (escolhida):** dá os 10 XP do acerto; só não conquista a Autonomia. É o
  que o doc já diz, e não castiga a Fluência, em que ser rápido é o certo. Registra
  na D-081 que refina a D-042. Risco médio: um chute certo e rápido vale 10 XP.
- **9B:** manter a D-042: sem XP. `Attempt` ganha o tempo e o tamanho do
  raciocínio, a seção 7 do doc muda, e é preciso dizer em quais itens vale, para
  não atingir a Fluência.

## 4. O que não fazer

- Função de regra (`mastery`, `streak`, `xpOf`) nesta história: só tipos, números
  e travas.
- Importar `ts-fsrs` em `types.ts`.
- Segundo bloco com `no-restricted-imports` para os mesmos arquivos (7.2).
- Acrescentar `DOM` ou `@types/node` ao core: tiraria a trava do 7.4.
- Campo para a fase Aprender: quem precisa é o ATL-146, que o acrescenta.
- Pôr o texto do Márcio no snapshot.

## 5. Recomendado

As opções A: fecham o contrato antes do fixture do ATL-77, mantêm o core sem
dependência de fora e deixam cada número num lugar só.

**Subtarefas, em ordem:**

1. **ATL-89 · types.ts e params.ts** (Opus). Tipos, incluindo `Rng` (a função de
   sorteio com semente que `planSession` recebe), números com a origem, exportação
   no `index.ts` e docs. Depende de: este plano aprovado.
2. **ATL-90 · Pureza e determinismo** (Opus). Lint, helper e script `test`. Não
   depende do código do ATL-89; vem depois pela ordem do ticket, e as duas mexem no
   `docs/06-decisoes.md`.

Este plano sobe no PR do ATL-89. No fim, uma validação independente (D-078).
Depois do ATL-89, o ATL-77 está livre.

## 6. Impacto em docs e testes

- **ATL-89:**
  - `docs/03-gregor.md`: tipos, assinaturas das seções 2, 3 e 8, XP da 7 (decisão
    9), lista e valores da 10, lugar dos testes na 11;
  - `docs/01-arquitetura.md`: resumo dos tipos e árvore de pastas;
  - `docs/07-glossario.md`: a confiança divide pelas dimensões que se aplicam, o
    XP do cartão não vem da nota, e entra "Inédito";
  - skill `atelie-gregor` (contrato) e skill `atelie-web` (`TIMED_PROOF_SECONDS`
    não existe mais; `proofEarned` vira `proofsEarned`);
  - o comentário de `packages/db/src/seed-history.ts:69-70`, que diz que
    `FAST_ANSWER_MS` não tem valor;
  - `docs/06-decisoes.md` (D-081).
- **ATL-90:** `docs/06-decisoes.md` (D-082), `CLAUDE.md` (comando de teste do
  core), `docs/01-arquitetura.md:205` e a seção Pureza da skill `atelie-gregor`.
- **Jira, com o plano aprovado:** ATL-89 e ATL-90 recebem os prompts. Anotar em:
  - ATL-77: a seção 11 do doc já foi corrigida; o fixture não leva o
    `ReviewHistory`;
  - ATL-91: `applicable`, e contar só provas de dimensão que se aplica;
  - ATL-92: a Compreensão conceitual é obrigatória no desbloqueio;
  - ATL-93: a assinatura nova;
  - ATL-94: `MemoryCard` pronto, `schedule` com `null` e a regra de lint já feita;
  - ATL-95: repetir o histórico em ordem, avaliando as provas a cada passo;
  - ATL-97: falta dizer como a sessão indica que 5 problemas formam uma rodada;
  - ATL-98: o comando de cobertura;
  - ATL-100: o XP pela tentativa e a decisão 9.
- **Testes que quebram:** nenhum.
- **Testes novos no ATL-89:** valores de `params.ts` coerentes entre si (Curta é a
  metade da Completa arredondada para cima; a rodada soma 5; os mínimos da rubrica
  cabem na soma exigida). É critério de aceite: a cobertura não obriga, porque o
  teste atual já importa o `index.ts`.
- **Testes novos no ATL-90:** o helper aceita função pura e reprova função que
  muda de resposta e função que altera a entrada. O lint é conferido com duas
  sondas, apagadas no fim: um arquivo comum e um no lugar do adaptador, com usos
  proibidos (inclusive `@atelie/db`) e permitidos.

## Revisão (2026-12-23)

Revisores: 4. Veredito: corrigir antes. Corrigido, e o Márcio respondeu
as decisões 8 e 9.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| Tentativa que conquista duas provas só daria o XP de uma | bloqueia | `proofsEarned` na 2A |
| `evaluateProofs` não diz qual tentativa conquistou a prova | importante | Retorno novo na 3A |
| Data de revisão em dois lugares | importante | Só em `card.dueAt`, na 1A |
| Ninguém cria o primeiro cartão | importante | `schedule` aceita `null`, na 1A |
| D-042 e doc discordam no XP do acerto rápido | importante | Virou a decisão 9 |
| Fuso da máquina e `format()` sem data escapam do lint e do helper | importante | Somados à 7A |
| A lista de módulos barraria arquivos do core e deixaria passar outros | importante | Nome exato e lista completa na 7A; medido de novo (7.3) |
| O script de teste falharia na pasta do pacote | importante | Comando corrigido (8.2) |
| `structuredClone` não compila no core | importante | Cópia por JSON |
| Nulos do `MemoryCard`, sentidos de `cardTry`, `notApplicable` aberto demais | menor | Definidos na 1A e na 2A |
| Glossário, skill `atelie-web`, árvore de pastas e comentário do seed desatualizados | menor | Somados à seção 6 |
| Lugar do helper, sonda do adaptador, origem do XP sem C-xx, frase errada sobre cobertura | menor | Corrigidos |
| Pontos dos tickets ATL-91, 92, 95, 97 e 98 | menor | Na lista do Jira |
