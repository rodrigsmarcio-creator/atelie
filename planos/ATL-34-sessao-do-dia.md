# ATL-34 · Sessão do dia em 4 blocos

Estado: aprovado em 2026-12-24 pela regra da rodada automática (D-089); o Márcio ainda não leu

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**.

## 1. Problema

O Gregor já sabe o que foi provado, o que está aberto e quando revisar. Falta juntar
isso em `planSession`, que monta a rotina do dia. O `docs/03-gregor.md` (seções 4 e 5)
traz a regra, mas deixa pontos em aberto:

1. **O que é "vencido".** `dueAt` guarda a hora. Um item estudado ontem às 20h30 não
   apareceria na sessão da manhã em que vence.
2. **Ordem e corte da revisão.** Quais itens entram quando não cabem todos, e o que o
   sorteio pode mudar.
3. **Usuário novo.** O doc pede o primeiro Ofício de cada matéria; a ordem geral pode
   trazer dois da mesma, e o teto do bloco pode deixar matéria de fora.
4. **O que praticar no reforço.** O doc diz quais Ofícios entram, não quais itens.
5. **Minutos.** Cartão custa 1,5 minuto, e tempo no projeto é inteiro.
6. **Rodada de 5 problemas.** Quem monta e como o app sabe que os 5 formam uma rodada
   (o ATL-97 manda decidir aqui).
7. **Motivo geral.** O doc pede um quando não há nada a estudar, e `DaySession` não tem
   onde pôr.
8. **"Precisa revisar" conta prova que não se aplica** (achado da validação do ATL-33).
9. **Matéria arquivada.** O snapshot não diz qual é, e a sessão a agendaria.

**Pronto quando:** com o `seed.json`, os 4 blocos saem com itens e motivos nos dois
modos; os casos de borda da seção 5 e o determinismo têm teste; e `needsReview` ignora
prova de dimensão que não se aplica.

## 2. O que foi verificado

- 1.1 `packages/core/src/memory/fsrs-adapter.ts:57`: `dueAt` é a hora da revisão mais o
  intervalo. Medido: vencimento às 20h30 de hoje, sessão às 9h de São Paulo: por
  instante não vence; por dia, vence.
- 1.2 O dia de calendário do fuso já é calculado em `fsrs-adapter.ts:16` e em
  `mastery/proof.ts:138`. O ATL-35 vai precisar dele também.
- 2.1 "`rng` só embaralha a ordem dos itens dentro de um Ofício" (`docs/03-gregor.md`,
  seção 5). Se embaralhasse antes do corte, mudaria **quais** itens entram.
- 3.1 No seed sem histórico, os Ofícios abertos são Derivada e regra da potência
  (30 min), Endereço IPv4 e máscara e Modelo em camadas TCP/IP (25 cada). 30 + 25 passa
  do teto de 50, e só o primeiro que não cabe entra como parcial (D-038).
- 4.1 `SkillState.errors` traz só datas; o item errado está em `attempts`.
- 4.2 `StateSnapshot.memory` não tem item arquivado
  (`packages/db/src/queries/snapshot.ts:96`), mas `attempts` pode citar um.
- 4.3 No seed, o único erro com menos de 14 dias é do Máximos e mínimos (11/12), refeito com
  acerto em 14/12; "agora" é 15/12.
- 5.1 "Tempo é inteiro em minutos" (`CLAUDE.md`); `plan_items.minutes` é inteiro
  (`packages/db/src/schema/plan_items.ts:30`).
- 6.1 No bloco 2, `itemIds` é vazio por contrato (`types.ts`, `SessionItem`): a prática
  acontece dentro do Ofício. O `round_id` é gerado pelo app "quando o Gregor monta o
  conjunto" (`docs/04-dados.md:182`).
- 6.2 Inédito é item sem nenhuma tentativa, nem com solução vista (`docs/03-gregor.md`).
- 7.1 "Um `reason` geral ('nada a estudar agora')" (seção 5) e "toda saída tem `reason`"
  (princípio 3).
- 8.1 `packages/core/src/memory/review.ts:46` olha `skill.proofs.length`; o resto do
  Gregor usa `provenDimensions`, que só conta as que se aplicam (D-083).

- 9.1 `subjects.archived_at` existe (`docs/04-dados.md:63`), mas a consulta do snapshot
  não o lê. Tirar os Ofícios dela da lista faria `pendingPrereqs` falhar em quem depende
  deles (`packages/core/src/graph/unlock.ts`).

**Em aberto, sem travar:** o snapshot não diz que uma Explicação espera a nota da Jane.
Um Ofício em que só falta isso continua "em andamento" e na frente do bloco 2. A regra é
a da seção 4; mudar pede dado novo, então fica para o Márcio decidir com o uso.

## 3. Opções

### Item 1: vencido

- **1A (recomendada):** vence por **dia de calendário** no fuso: dia de `dueAt` igual ou
  anterior ao de `now`. O atraso é em dias; no próprio dia, 0 ("vence hoje"). A conta do
  dia sai do adaptador para um arquivo pequeno (`calendar.ts`), usado pelos dois.
  O primeiro acerto vence de novo em 10 minutos (passo curto do FSRS), então **o item cuja
  última tentativa válida de hoje foi acerto sai dos blocos 1, 3 e 4** e volta amanhã, se
  ainda vencer. Cartão com nota final Errei não é acerto. Risco baixo.
- **1B:** por instante. O que entra dependeria da hora em que o Márcio abre o app.

### Item 2: ordem e corte da revisão (blocos 1 e 4)

- **2A (recomendada):** Ofícios em ordem: no bloco 1, primeiro os pré-requisitos diretos
  dos Ofícios que entraram no bloco 2; depois, o maior atraso; empate por `id`. Dentro
  do Ofício, os itens mais atrasados primeiro. O corte pelo teto vem **antes** do
  sorteio: o `rng` só muda a ordem dos escolhidos. O bloco 2 é calculado antes do 1. O
  motivo do bloco diz quantos vencidos ficaram de fora. Vale também para Ofício
  bloqueado ou sem prova: item vencido se revisa pela data. Risco baixo.
- **2B:** ordenar itens soltos por atraso. Espalha o mesmo Ofício pelo bloco e contraria
  "agrupados por Ofício".

### Item 3: usuário novo

- **3A (recomendada, revisar):** sem nenhuma tentativa, o bloco 2 traz o melhor Ofício de
  **cada** matéria, por peso, como o doc pede, sem passar do teto. Se não cabem inteiros,
  o tempo é repartido por igual: quem precisa de menos usa só o que precisa, e a sobra vai
  para os outros. Quem não entra inteiro é estudo parcial. No seed: 25 + 25 na Completa,
  13 + 12 na Curta. Só o usuário novo tem mais de um parcial; é exceção à D-038, para
  cumprir o caso de borda do doc. Sobrando tempo, entram os demais que caibam. A partir da
  primeira tentativa vale a ordem geral. Risco baixo.
- **3B:** só enquanto couber no teto. No seed, Redes ficaria de fora: contraria o doc.
- **3C:** só a ordem geral. Uma matéria com dois Ofícios de raiz tiraria a vez da outra.

### Item 4: itens do reforço (bloco 3)

- **4A (recomendada):** primeiro os Ofícios com erro recente (mais erros antes), depois
  os "Precisa revisar" com exercício vencido que não coube no bloco 1 (mais atraso
  antes). De cada um entram os exercícios errados na janela de `ERROR_WINDOW_DAYS`, do
  erro mais novo para o mais antigo, e depois os vencidos que sobraram. Fica de fora o
  que já está no bloco 1, o item arquivado e o que já foi acertado hoje (1A). Ofício sem item sobrando não entra. Item
  inédito nunca entra, para não gastar os problemas da rodada. Risco médio: um erro
  corrigido volta por até 14 dias; é a regra atual da fila, a rever com o uso.
- **4B:** todos os exercícios já vistos do Ofício. Enche o bloco com o que ele já sabe.

### Item 5: minutos

- **5A (recomendada):** o corte usa o custo exato (13 cartões = 19,5 min cabem em 20). Os
  minutos mostrados são inteiros: o acumulado do bloco arredondado para cima, menos o que
  já foi contado. A soma dos Ofícios é igual ao bloco e nunca passa do teto. Risco baixo.
- **5B:** arredondar cada Ofício para cima. A soma poderia passar do teto.

### Item 6: rodada de problemas

- **6A (recomendada):** função à parte, `problemRound(skill, state, rng?)`, em
  `planner/round.ts`, que devolve `{ itemIds, reason }`: os 5 inéditos na composição de
  `PROBLEM_ROUND`, ou lista vazia com o motivo (já provada, não se aplica, faltam
  inéditos). **A sessão não precisa avisar nada:** o app chama a função quando o Márcio
  começa os problemas do Ofício, e os 5 IDs devolvidos são a rodada; aí ele gera o
  `round_id`. Escolhe por `id`; o `rng` só muda a ordem dos 5. Sem coluna nova. **Risco
  registrado:** a rodada só existe no banco pelas tentativas (`review_logs.round_id`). Se o
  app fechar no meio, os que faltavam responder se perdem, e chamar de novo dá outros 5. Quem
  grava respostas (ATL-82) decide como retomar; fica anotado lá. Risco médio.
- **6B:** marcar a rodada dentro da `DaySession`. Reservaria itens num plano que pode não
  ser executado e pediria campo novo no banco.

### Item 7: motivo geral

- **7A (recomendada):** `DaySession` ganha `reason: string[]`, sempre preenchido: "nada a
  estudar agora" com os 4 pulados; senão, o total de minutos e de blocos. Muda o contrato
  da D-081 com um campo a mais; ninguém o usa ainda. O banco não guarda o campo, mas ele
  se refaz pelos blocos. Risco baixo.
- **7B:** repetir a frase nos 4 blocos. Esconde o motivo de cada um.

### Item 8: prova que não se aplica

- **8A (recomendada):** `needsReview` usa `provenDimensions`. Correção de uma linha, em
  commit próprio do ATL-94. Cumpre a D-083, sem decisão nova. Risco baixo.

### Item 9: matéria arquivada

- **9A (recomendada):** `SubjectState` ganha `archived: boolean`, lido de
  `subjects.archived_at` pela consulta do snapshot. A sessão não agenda nada da matéria
  arquivada (nos 4 blocos), mas os Ofícios dela seguem no snapshot e valem como
  pré-requisito. Sem migration; o fixture é exportado de novo. Risco baixo.
- **9B:** filtrar na rota. Quebra quem tem pré-requisito nela.

## 4. O que não fazer

- Fase Aprender (ATL-139), ofensiva e XP (ATL-35), rota `/api/session` (ATL-81), gravação
  em `plans` ou qualquer tela.
- Fórmula com pesos, prazo de prova ou intercalação (depois do MVP).
- Redistribuir o tempo de bloco vazio, ou dar estudo parcial a um segundo Ofício (salvo o
  usuário novo, 3A).
- Migration, dependência nova ou número novo em `params.ts`: os que existem bastam.
- Mudar `dueAt` para guardar só o dia: a hora ainda serve à recuperabilidade.
- Trocar a conta de dia do `proof.ts`: funciona e não é deste ticket.

## 5. Recomendado

As opções A: seguem o texto do doc onde ele fala e escolhem o mais simples de explicar
onde ele cala.

No seed, à mão: bloco 1 com os 3 exercícios vencidos do Endereço IPv4 e máscara (6 min);
bloco 2 com Regra do produto e do quociente e Regra da cadeia (50 min; na Curta, só a
primeira, 25 min); bloco 3 com o item errado do Máximos e mínimos (2 min); bloco 4 com 2
cartões do Endereço IPv4 e máscara (3 min). Essa é a tabela esperada do teste.

**Commits, em ordem:**

1. **ATL-94 · "Precisa revisar" ignora prova que não se aplica** (Opus). `review.ts`, o
   tipo de entrada de `provenDimensions`, teste e uma frase nos docs. Leva este plano.
2. **ATL-96 · Ordenação com `breakdown`** (Opus). `calendar.ts` (o adaptador passa a
   usá-lo), `planner/queue.ts` (o que está vencido, o que errou e o que já foi acertado
   hoje), `planner/order.ts` e `SubjectState.archived` até o snapshot do `db`.
   `newMaterialCandidates(state)` tira bloqueado, Dominado e matéria arquivada;
   `orderNewMaterial(candidates, state)` só ordena o que recebe. "Em andamento" conta só
   provas que se aplicam. Matéria ausente do snapshot falha com o nome do Ofício. Depende
   de: 1 (o tipo de `provenDimensions` e o `needsReview` corrigido).
3. **ATL-97 · `planSession`** (Opus). `planner/session.ts`, `planner/round.ts`,
   `DaySession.reason` e cópia de todos os números em `params`. Depende de: 2.
4. **ATL-98 · Casos de borda e determinismo** (Opus). Testes, e a correção do que eles
   acharem. Depende de: 3.

Contrato:

```ts
planSession(state: StateSnapshot, mode: SessionMode, rng?: Rng) -> DaySession   // + reason
problemRound(skill: SkillState, state: StateSnapshot, rng?: Rng) -> { itemIds: ULID[]; reason: string[] }
```

`breakdown`: bloco 2, `emAndamento`, `peso`, `unlocks`, `depth` (e `primeiroDaMateria`
no usuário novo); blocos 1 e 4, `preRequisito` (só no 1), `diasDeAtraso`, `vencidos`; bloco
3, `errosRecentes`, `precisaRevisar`, `diasDeAtraso`.

## 6. Impacto em docs e testes

- **ATL-94:** `docs/03-gregor.md`, seção 3, e `docs/07-glossario.md` ("prova que se
  aplica").
- **ATL-96:** `docs/03-gregor.md`, seções 3 e 4 (vencido por dia; ordem da revisão e do
  reforço; `SubjectState.archived`), `docs/04-dados.md` (consulta de vencidas pelo fim do
  dia, matéria arquivada), `docs/07-glossario.md` (retoque vencido por dia) e D-092.
- **ATL-97:** `docs/03-gregor.md` (tipos, seções 5 e 9), resumo em
  `docs/01-arquitetura.md`, skill `atelie-gregor` (contrato) e D-093.
- **Jira:** anotar no ATL-82 o risco de perder a rodada começada; no ATL-81, que
  `plans.params_json` está tipado sem lista nem objeto, e `DaySession.params` tem os dois.
- **Testes que mudam de propósito:** a forma do `SubjectState` em `fixture.test.ts`; o
  `seed.json` ganha `archived: false` nas matérias.
- **Testes novos, com datas fixas:**
  - ATL-94: Ofício só com prova de Fluência marcada "não se aplica" não liga o marcador;
    com outra prova que se aplica, liga.
  - ATL-96: cada critério decide sozinho e o `id` desempata; prova que não se aplica não
    põe o Ofício em andamento; bloqueado, Dominado e matéria arquivada fora dos candidatos;
    usuário novo com duas raízes na mesma matéria; matéria ausente falha; `dueAt` às 22h de
    São Paulo com sessão às 9h do mesmo dia entra; às 10h de amanhã com sessão às 22h de
    hoje, não (os dois falham em dia UTC); outro fuso; empate por `itemId`; acerto hoje sai, erro depois do acerto volta;
    pré-requisito do bloco 2 antes do mais atrasado; mais erros antes; o `archived` sai do
    banco.
  - ATL-97: a tabela do seed nos dois modos; usuário novo repartido; estudo parcial;
    próximo que caiba; sobra do bloco 1 no 3, sem repetir item; acerto hoje fora dos blocos
    1, 3 e 4; item arquivado; matéria arquivada que é pré-requisito; mais vencidos que o
    teto dão o mesmo conjunto com várias sementes e sem `rng`; minutos inteiros que somam o
    bloco e não passam do teto; `params` completo e independente do original; rodada
    completa, sem inéditos suficientes, com solução vista, já provada e que não se aplica.
  - ATL-98: usuário novo no seed; nada disponível; tudo Dominado e nada vencido; snapshot
    vazio; motivo em todo bloco e item; determinismo com e sem `rng`; entrada em outra ordem
    dá a mesma saída; `rng` muda só a ordem dos itens; número trocado (`vi.mock` de
    `params`) muda o `breakdown`, e bloco curto demais para um item é pulado com motivo.

## Revisão (2026-12-24)

Veredito: corrigir antes. Nada bloqueia. Corrigido.

| Achado | O que foi feito |
|---|---|
| O 1º acerto vence em 10 minutos e voltaria no mesmo dia | Acerto hoje sai dos blocos 1, 3 e 4 (1A) |
| Matéria arquivada seria agendada; filtrar na rota quebra o pré-requisito | `SubjectState.archived` (item 9) |
| Usuário novo não recebia um Ofício de cada matéria | Tempo repartido, sem passar do teto (3A) |
| Teste de fuso passaria com dia UTC; sorteio com corte sem teste | Dois casos às 22h; várias sementes acima do teto |
| "Em andamento" e o filtro dos candidatos sem dono claro | Provas aplicáveis; `newMaterialCandidates` filtra (ATL-96) |
| Rodada de 5 perdida se o app fechar | Risco na 6A e anotação no ATL-82 |
| Docs, nomes do seed e dependência entre commits | Seções 5 e 6 |
