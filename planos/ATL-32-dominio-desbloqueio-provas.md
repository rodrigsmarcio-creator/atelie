# ATL-32 · Domínio por 5 dimensões, desbloqueio e provas

Estado: aprovado em 2026-12-24 pela regra da rodada de teste (sem achado que bloqueie); o Márcio ainda não leu

## 1. Problema

O contrato e os números já existem (ATL-31), mas nenhuma regra existe. Falta o
Gregor dizer quanto de um Ofício está dominado, o que está aberto e quando uma
prova foi conquistada. As fórmulas estão no `docs/03-gregor.md`; este plano fecha
os pontos em que o texto deixa margem ou se contradiz.

1. **Motivo do domínio.** Os tickets pedem `reason` em toda saída; o contrato de
   `mastery` não tem.
2. **Dimensões que se aplicam.** O doc diz de 3 a 5; pode ser 2.
3. **Estado com pré-requisito novo.** Um Ofício já provado pode ganhar um
   pré-requisito não cumprido. Bloqueado ou não?
4. **Ordem das subtarefas.** O estado (ATL-91) usa o desbloqueio (ATL-92).
5. **Ciclo no grafo.** O ATL-92 pede `findCycle` no core; a importação já tem a
   conta, no `db`.
6. **Quando a prova nasce.** Uma chamada olha só a situação final ou o caminho?
7. **Margens nos critérios.** Fluência por dia, rodada com item repetido, prova
   completada por um erro.
8. **Regra em dois lugares.** O `seed.test.ts` tem uma cópia provisória dos
   critérios.

**Pronto quando:** `mastery`, `skillStatus`, `isUnlocked`, `unlocksCount`,
`findCycles` e `evaluateProofs` existem com testes de datas fixas; e as provas do
seed, escritas à mão, saem iguais das regras.

## 2. O que foi verificado

- 1.1 `docs/03-gregor.md:18`: "Toda saída tem `reason`". O contrato
  (`docs/03-gregor.md:198`) não traz o campo, e o ATL-91 pede.
- 2.1 A importação aceita as três dimensões opcionais juntas em `not_applicable`
  (`packages/db/src/import/schema.ts:134-144`): 5 − 3 = 2, e não 3.
- 3.1 A tabela de estados põe Bloqueado primeiro, só pela regra do pré-requisito
  (`docs/03-gregor.md:228`; glossário, "Estados do Ofício"). O teste do seed já lê
  assim (`stateOf`, em `packages/db/src/seed.test.ts`).
- 4.1 `skillStatus` precisa saber se os pré-requisitos foram cumpridos, e isso é
  `isUnlocked` (`docs/03-gregor.md:245`).
- 5.1 `findCycles` existe em `packages/db/src/import/validate.ts:21-61`, é pura,
  tem testes pela importação, e devolve **grupos** de Ofícios presos em ciclo, não o
  caminho de cada ciclo. O doc diz que ela mora no core
  (`docs/03-gregor.md:255`). O `db` pode importar o core.
- 6.1 "Se mais de uma serve, vale a primeira que completou o critério"
  (`docs/03-gregor.md:507`). O ATL-95 teme que uma chamada só no fim perca prova
  conquistada antes de um erro.
- 7.1 Fluência: "9 acertos nos últimos 10 [...] em 2 dias [...] no mínimo 4 por
  dia" (`:524`). A D-043 e o comentário de `FLUENCY_MIN_PER_DAY` falam em
  **exercícios** por dia; o teste provisório do seed conta **acertos**.
- 7.2 A rodada só é avaliada com as 5 respostas (`:535`), com 4 acertos. Se o
  5º problema for o errado, quem completa o critério é uma tentativa **errada**. A
  seção 8 manda gravar prova só "se acerto" (`:496`): essa prova se perderia. O
  mesmo vale na Fluência: com 6 acertos num dia e 3 no outro, o 10º exercício,
  mesmo errado, fecha 9 de 10 e 4 no segundo dia.
- 7.3 Rodada exige item "nunca visto antes" (C-08); ver a solução também gasta o
  ineditismo (glossário, "Inédito").
- 8.1 `packages/db/src/seed.test.ts:32`: "Provisório: o ATL-93 passa a ser o dono
  destas regras".

**Em aberto, para outros tickets** (não travam este):

- **ATL-100, decisão do Márcio:** a tentativa errada que completa uma prova (rodada
  de problemas ou Fluência) leva os 40 XP da prova? Os textos colidem: a D-027 e a seção 7 dizem que erro não
  dá XP, e a mesma seção 7 dá XP por prova conquistada. Recomendação: dar só o
  bônus, sem os 10 do acerto, porque a prova foi ganha pelo conjunto. Isso refinaria
  a D-027.
- **ATL-95:** reconstruir pode mudar provas já gravadas. A reimportação altera
  `expected_seconds` e "não se aplica", e o histórico usa o valor atual do item.
  Recomendação: a reconstrução só acrescenta prova, nunca tira (princípio 7).
- **ATL-81 e ATL-97:** matéria arquivada entra no snapshot, que não tem como
  dizer que ela está arquivada. Hoje nada arquiva matéria no app.

## 3. Opções

### Item 1: motivo do domínio

- **1A (recomendada):** `mastery` e `skillStatus` devolvem `reason: string[]`. É
  um campo a mais; nada do contrato da D-081 sai. `isUnlocked` segue booleano e o
  motivo do bloqueio, com os nomes dos pré-requisitos, sai do `skillStatus`.
  `evaluateProofs` segue como está: a tentativa apontada é o motivo. Risco baixo;
  desfaz tirando o campo.
- **1B:** sem motivo, como está no contrato. Contraria o princípio 3 e o ticket.

### Item 2: dimensões que se aplicam

- **2A (recomendada):** corrigir o doc e a skill para 2 a 5. Com 2, provar as duas
  é **Dominado** direto, sem passar por Liberado. Prova de dimensão marcada "não
  se aplica" não conta (já aprovado na ATL-31), então remarcar pode baixar
  `dimensions`; erro nunca baixa. A prova continua gravada. Risco baixo.
- **2B:** proibir as três juntas na importação. Muda uma regra de conteúdo já
  decidida (D-043, D-057).

### Item 3: pré-requisito novo num Ofício já provado

- **3A (recomendada):** Bloqueado vem primeiro, como a tabela lista. É escolha
  nossa: a tabela não diz o que vale quando duas linhas servem. As provas ficam
  guardadas e o estado volta sozinho quando o pré-requisito for cumprido. O
  bloqueio **não desce em cascata**: o desbloqueio olha as provas do pré-requisito
  (a fórmula da seção 2), não o estado dele. Risco baixo: só acontece se uma
  importação acrescentar pré-requisito.
- **3B:** quem tem prova nunca aparece bloqueado. Muda a tabela aprovada.

Pré-requisito que não está na lista recebida é erro de quem chamou (o banco
garante que ele existe): a função falha com mensagem clara, em vez de trancar o
Ofício para sempre em silêncio. Por isso `all` são os Ofícios de **todas** as
matérias.

### Item 4: ordem

- **4A (recomendada):** `status.ts` passa do ATL-91 para o ATL-92, junto do
  desbloqueio que ele usa. Cada commit fica completo. Risco baixo.
- **4B:** manter e escrever o desbloqueio dentro do ATL-91, refeito em seguida.

### Item 5: ciclo no grafo

- **5A (recomendada):** mover a função que já existe para
  `packages/core/src/graph/validate.ts`, sem mudar o que ela faz, e a importação
  passa a usá-la. Uma regra, um lugar. Fica `findCycles` (os grupos em ciclo), e não
  o `findCycle` do ticket (um caminho): a importação mostra todos os grupos, e os
  nomes já bastam para achar o erro. Risco baixo:
  os testes da importação já cobrem e não mudam.
- **5B:** criar `findCycle` no core e deixar a do `db`. Duas contas para a mesma
  regra.

### Item 6: quando a prova nasce

- **6A (recomendada):** `evaluateProofs` percorre o histórico em ordem e devolve a
  primeira tentativa em que o critério ficou cumprido, mesmo que um erro depois o
  desfaça. Com o mesmo conteúdo, chamar a cada tentativa ou uma vez no fim dá o
  mesmo resultado, **menos na Explicação**: a nota chega depois, e o histórico não
  traz a data dela. Se a segunda explicação for avaliada antes da primeira, a
  reconstrução aponta a primeira. A prova é a mesma; muda a tentativa. Quem monta o
  histórico deixa `rubric: null` na nota posterior a `now`.
  - Só olha tentativas até `now`, na ordem recebida (data e, no empate, ID).
  - Pula dimensão já conquistada ou que não se aplica. Para recalcular do zero,
    passar `proofs: []`.

  Risco baixo.
- **6B:** olhar só a situação final. Exige chamar a cada passo; se alguém
  esquecer, a prova some.

### Item 7: margens nos critérios

- **7A (recomendada):**
  - Fluência: entre os últimos 10 exercícios válidos de fluência, 9 acertos dentro
    do tempo e pelo menos 2 dias com 4 desses **exercícios** cada, certos ou não. É
    o texto da D-043. Com 9 feitos e 9 certos, já vale. Acerto lento ocupa lugar na
    janela e não conta como acerto. Um terceiro dia com menos de 4 não atrapalha.
  - Conceitual: contam as evidências cujo último registro válido é acerto; os 2
    dias saem dos acertos delas.
  - Problemas: de cada rodada contam só as tentativas válidas em item sem nenhuma
    tentativa anterior. As categorias têm de fechar 2, 2 e 1. Repetir um item na
    rodada não conserta o erro. Solução vista em qualquer item invalida a rodada
    inteira ("sem ajuda"), mesmo que o app reponha o item.
  - A prova vai para a tentativa que completou o critério, certa ou errada (7.2).
    A seção 8 do doc deixa de exigir acerto.
  - Tentativa com solução vista é ignorada em todas, e cartão também.

  Risco médio: são leituras do texto, não medições. Todos os números continuam em
  `params.ts`.
- **7B:** Fluência com 4 **acertos** por dia, como no teste provisório do seed. Mais
  exigente que a D-043; precisaria de decisão nova.

Limite já aceito na D-043: repetir o mesmo exercício de fluência conta. Ela não pede
itens diferentes.

### Item 8: cópia no teste do seed

- **8A (recomendada):** o `seed.test.ts` passa a chamar `evaluateProofs` (com
  `proofs: []`, senão ela não devolve nada) e `skillStatus`, e a cópia provisória
  sai. O teste compara a prova **e** a tentativa com a tabela `proofs`, escrita à
  mão: a conferência continua independente. As situações esperadas não mudam.
  Risco baixo.
- **8B:** manter a cópia. Mudou a regra, o teste do seed cobraria a antiga.

## 4. O que não fazer

- Mexer em schema, migration ou nos números dos critérios da seção 9.
- Gravar prova no banco: quem grava é a rota da prova e o ATL-95.
- Consulta que monta o `ReviewHistory`: nasce com quem grava (ATL-95). Aqui, só no
  teste.
- `needsReview` e FSRS (ATL-94), XP (ATL-100).
- Número solto na lógica: tudo vem de `params.ts`.

## 5. Recomendado

As opções A: seguem o texto aprovado, evitam regra repetida e fecham o caso em que
uma prova se perderia.

**Subtarefas, em ordem** (já existem no Jira; mesma sessão, um commit cada):

1. **ATL-91 · mastery** (Opus). `mastery/mastery.ts`: dimensões, as que se
   aplicam, confiança, o que falta e motivo. Erro conta se não for posterior a `now`
   e tiver menos de `ERROR_WINDOW_DAYS` × 24 horas.
2. **ATL-92 · Desbloqueio, ciclo e estado** (Opus). `graph/unlock.ts`,
   `graph/validate.ts` e `mastery/status.ts`. Depende de: 1.
3. **ATL-93 · evaluateProofs** (Opus). `mastery/proof.ts` e a troca no
   `seed.test.ts`. Depende de: 1 e 2.

Contrato novo, com os tipos em `types.ts` e as funções exportadas no `index.ts`:

```ts
mastery(skill, now) -> { dimensions, applicable, confidence, missing, reason }
skillStatus(skill, all) -> { status, reason }
// status: 'bloqueado' | 'disponivel' | 'em_pratica' | 'liberado' | 'dominado'
findCycles(graph: ReadonlyMap<ULID, readonly ULID[]>) -> ULID[][]
```

No fim, uma validação independente (D-078).

## 6. Impacto em docs e testes

- **ATL-91:** `docs/03-gregor.md` seção 1 e skill `atelie-gregor` (`reason`;
  `applicable` de 2 a 5; remarcar pode baixar `dimensions`) e
  `docs/06-decisoes.md` (D-083).
- **ATL-92:** `docs/03-gregor.md` seções 1 e 2, a skill (contrato),
  `docs/07-glossario.md` (Bloqueado olha as provas do pré-requisito) e
  `docs/06-decisoes.md` (D-084: sem cascata, `findCycles` no core).
- **ATL-93:** `docs/03-gregor.md` seções 8 e 9 e `docs/06-decisoes.md` (D-085, com
  as leituras do item 7).
- **Jira:** anotar em ATL-95 (só acrescentar prova; `proofs: []`; ordem das notas),
  ATL-100 (o bônus) e ATL-81/97 (matéria arquivada).
- **Testes que quebram:** nenhum. O `seed.test.ts` muda de propósito.
- **Testes novos:**
  - ATL-91: 0 a 5 dimensões; prova repetida; "não se aplica", inclusive em dimensão
    já provada; erro dentro, no limite, fora da janela, igual a `now` e depois de
    `now`; teto; determinismo.
  - ATL-92: raiz; pré-requisito com 1, com 2 e com 2 sem a conceitual; vários;
    ausente; `unlocksCount` só de diretos, e 0; cadeia X → A → B sem cascata; ciclo
    direto, indireto, de si mesmo, dois com um Ofício em comum, nenhum e grafo
    vazio; cada estado; os 8 Ofícios do fixture; determinismo.
  - ATL-93, uma falha por condição:
    - Autonomia: 2.999 e 3.000 ms; 14 e 15 caracteres;
    - Conceitual: 2 evidências; sem a discriminação; 1 dia; último registro errado;
    - Fluência: 8 acertos; 3 exercícios num dos dias; tempo exato no limite e 1 ms
      acima; sem tempo esperado; acerto antigo fora da janela;
      6 e 3 acertos e depois um erro que completa;
    - Problemas: 3 acertos; transferência errada; 4 respostas; item já visto;
      solução vista com item reposto e no 5º item; duas rodadas misturadas; rodada fechada por erro;
    - Explicação: sem nota; soma 7; cada mínimo violado; duas aprovadas;
    - gerais: duas provas numa tentativa; solução vista; cartão; "não se aplica"; já
      conquistada; virada do dia em São Paulo; erro depois da prova; histórico
      vazio; `now` no passado; mesma data; determinismo; o seed inteiro.

## Revisão (2026-12-24)

Revisores: 4. Veredito: corrigir antes. Nada bloqueia, e nenhuma opção
contraria uma decisão depois das correções. Corrigido.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| A Fluência por 4 acertos ao dia é mais exigente que a D-043, que fala em exercícios | importante | A 7A passou a seguir a D-043; a leitura antiga virou a 7B |
| "Uma chamada no fim dá o mesmo resultado" é falso na Explicação | importante | Exceção escrita na 6A e anotada para o ATL-95 |
| A reconstrução poderia tirar prova conquistada | importante | Fora deste escopo; anotado para o ATL-95 |
| Não dizia se o bloqueio desce em cascata | importante | Não desce; escrito na 3A, com teste |
| Rodada com solução vista ficava sem regra | importante | Invalida a rodada, na 7A |
| Erro com data futura contaria como recente | importante | Corrigido no ATL-91, com teste |
| `findCycles` devolve grupos, e não caminhos | importante | Escrito em 5.1 e na 5A |
| Lista de testes vaga; faltava `unlocksCount` | importante | Uma falha por condição, na seção 6 |
| No seed, provas preenchidas esvaziariam a conferência | importante | `proofs: []` e comparação da tentativa, na 8A |
| Bônus de XP em tentativa errada colide com a D-027 | importante | Fica para o Márcio decidir no ATL-100 |
| Assinaturas, exportações, glossário e decisão por commit | menor | Somados às seções 5 e 6 |
| Pré-requisito ausente faz a função falhar | menor | `all` são todos os Ofícios, no item 3 |
| Ordem e empate do histórico; item repetido na Fluência | menor | Escritos na 6A e na 7A |
| Segunda conferência, só do que mudou: um erro também pode completar a Fluência | importante | Escrito em 7.2, na dúvida do ATL-100 e nos testes |
