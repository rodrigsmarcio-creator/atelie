# ATL-35 · Ofensiva, XP e nível

Estado: aprovado em 2026-12-24 pela regra da rodada automática (D-089); o Márcio ainda não leu

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**.

## 1. Problema

O Gregor já calcula domínio, revisão e a sessão do dia, mas não conta os dias seguidos nem
o XP. O Painel e a Ficha dependem disso. Falta:

1. **Ofensiva:** `streak`. A regra está pronta; falta dizer o que fazer com tentativa
   posterior a `now`.
2. **XP:** `xpOf` e a soma. A regra está pronta, mas o ticket ainda cita textos superados.
3. **Nível:** `level`. A curva está pronta; `xpToNext` pode ser lido de duas formas.
4. **Fase Aprender:** o teste direto de que ela não dá XP nem ofensiva, que o ATL-139 deixou
   pendente.

**Pronto quando:** as três contas seguem as seções 6 e 7 do `docs/03-gregor.md`, com teste de
cada evento, da virada do dia em São Paulo e das fronteiras de nível; e a fase Aprender tem
teste direto para domínio, ofensiva e XP.

## 2. O que foi verificado

- 1.1 Qualquer tentativa conta; sem tentativa hoje, vale a sequência até ontem; sem proteção
  de dia perdido (`docs/03-gregor.md`, seção 6; C-16, D-021, D-027).
- 1.2 `calendarDays(timezone)` já dá o dia do usuário como número corrido, testado às 23h59 e
  00h01 de São Paulo (`packages/core/src/calendar.ts`).
- 1.3 As provas e os erros recentes já ignoram o que é posterior a `now`
  (`mastery/proof.ts`, D-085; `mastery/mastery.ts`, D-083). A seção 6 não fala disso.
- 2.1 `Attempt` já traz tudo o que o XP usa: `correct`, `viewedSolution`, `kind`, `cardTry`,
  `writtenChars` e `proofsEarned` (`packages/core/src/types.ts`). Os valores já estão em
  `params.ts`. **Não falta tipo, parâmetro nem migration.**
- 2.2 O ATL-35 diz "cartão Errei não dá XP", e o ATL-100 cita Difícil, Bom e Fácil. A D-043
  trocou a base: o XP vem da tentativa ou do texto, **nunca da nota**. O próprio ATL-100 tem a
  atualização. Vale a D-043.
- 2.3 O erro que completa uma prova dá só o bônus (D-088). Uma tentativa pode completar duas
  provas (D-081). Acerto rápido dá os 10 XP (D-081).
- 2.4 Tentativa com solução vista nunca completa prova: os critérios de `mastery/proof.ts`
  só contam as válidas.
- 3.1 `level` devolve `{ level, xpInLevel, xpToNext }`. Nenhum documento diz se `xpToNext` é o
  que falta ou o custo do nível. O Painel pede "nível e XP com barra" (`docs/05-atelie.md`).
- 4.1 `session-learn.test.ts`, grupo "ler não conta", testa o domínio direto e deixa um
  comentário apontando para o ATL-99 e o ATL-100. A D-094 registra o critério como não
  atendido por completo.
- 5.1 No `seed.json`, contado por script: 95 tentativas em 21 dias. São 14 dias
  seguidos, um de falha (8/12) e 7 até "hoje" (15/12). XP: 74 acertos em exercício (740),
  11 provas (440), 12 cartões na 1ª tentativa (84) e 7 dissertativos com o mínimo escrito
  (21) = **1.285**, ou seja, nível 5, com 285 no nível e 215 para o próximo. Não há cartão na
  2ª ou 3ª tentativa, esgotado, nem solução vista: esses casos pedem teste próprio.

## 3. Opções

### Item 1: tentativa posterior a `now`

- **1A (recomendada):** ignorar, na ofensiva e no XP, como nas provas (D-085) e nos erros
  (D-083). Risco baixo.
- **1B:** contar. Um relógio adiantado criaria dia de estudo que ainda não aconteceu.

### Item 2: XP

- **2A (recomendada):** `xpOf(attempt)` nesta ordem: solução vista dá 0; exercício dá 10 se
  certo, mais 40 por prova em `proofsEarned`, mesmo se errado; cartão de alternativas certo dá
  7, 5 ou 3 pela tentativa, e esgotado dá 0; cartão dissertativo dá 3 com o mínimo escrito,
  sem olhar `correct` nem a nota. `totalXp(attempts, now)` soma, como pede o ATL-100, e entra
  no contrato; o `now` deixa de fora a tentativa futura, para concordar com a ofensiva.
  Risco baixo.
- **2B:** seguir o texto antigo dos tickets, com XP pela nota. Contraria a D-043.

### Item 3: `xpToNext`

- **3A (recomendada):** é **o que falta** para o próximo nível. A barra sai de
  `xpInLevel / (xpInLevel + xpToNext)`. Exemplos: 0 XP → nível 1, 0 e 100; 99 → nível 1, 99
  e 1; 100 → nível 2, 0 e 200; 300 → nível 3, 0 e 300. A conta desconta o custo de cada
  nível num laço, só com inteiros. Risco baixo.
- **3B:** é o custo inteiro do nível. O nome sugere o contrário, e a tela teria de subtrair.

### Item 4: fase Aprender

- **4A (recomendada):** no grupo "ler não conta", com um Ofício na fase
  (`learnMinutes > 0`): sem tentativa, ofensiva 0 e `activeToday` falso, e XP 0 no nível 1.
  Com tentativa de ontem em outro Ofício, planejar a leitura hoje deixa a ofensiva em 1,
  `activeToday` falso e o XP igual. Como contraprova, uma resposta certa no Ofício muda os dois. O
  teste de domínio já existe e fica. **Limite:** as contas só recebem tentativas; o teste não
  cobre um app que grave tentativa ao abrir o texto. Isso é da tela (ATL-129).
- **4B:** só o caso sem tentativa. Passaria mesmo se as contas dessem sempre 0.

## 4. O que não fazer

- Tela, rota, tabela ou coluna: os três números são derivados.
- Mudar valor de XP, a curva ou os tipos.
- Proteção de dia perdido (D-027) e benefícios por nível.
- Devolver `reason`: são contagens, não decisões de agenda, e o contrato não o prevê.
- Fórmula com raiz quadrada para o nível: pode errar por arredondamento na fronteira.

## 5. Recomendado

As opções A: implementam o que já foi decidido e só fecham as duas lacunas.

**Commits, em ordem:**

1. **ATL-99 · Ofensiva do Gregor** (Opus). `streak/streak.ts`, exportação no `index.ts`,
   testes, a parte da ofensiva no grupo "ler não conta", docs e D-095. Leva este plano.
2. **ATL-100 · XP e nível do Gregor** (Opus). `xp/xp.ts` com `xpOf`, `totalXp` e `level`,
   exportação, testes, a parte do XP em "ler não conta", docs e D-096. Fecha o critério do
   ATL-139 e do ATL-147. Depende de: 1, porque os dois mexem nos mesmos arquivos.

## 6. Impacto em docs e testes

- **ATL-99:** `docs/03-gregor.md` (tipo de retorno e seção 6: tentativa posterior a `now` não
  conta) e D-095, com a escolha 1A.
- **ATL-100:** `docs/03-gregor.md`, seção 7, e a skill `atelie-gregor` (contrato com
  `totalXp` e o sentido de `xpToNext`); `docs/06-decisoes.md`: D-096 com as escolhas 2A e
  3A e os limites conhecidos, e, na D-094, a nota de que o critério pendente foi atendido.
- **Testes que mudam:** o comentário de pendência em `session-learn.test.ts` sai.
- **Testes novos, com datas fixas:**
  - Ofensiva: vazio; 23h59 e 00h01 de São Paulo são dois dias, e dois horários que só viram o
    dia em UTC são um; hoje sem tentativa conta até ontem; última tentativa anteontem zera
    `current` e mantém `best`; errada, solução vista e cartão contam, cada um sozinho; várias
    no mesmo dia contam um; virada de mês e de ano; `best` no passado e `best` igual à atual;
    tentativa futura ignorada; entrada fora de ordem; seed (7, 14, ativo); determinismo.
  - XP: cada linha da tabela; acerto com uma e com duas provas (50 e 90); erro com uma prova (40),
    com duas (80) e sem (0); solução vista com acerto, em exercício e em cartão (0); cartão esgotado (0,
    mesmo com 20 caracteres escritos); tentativa futura fora da soma;
    dissertativo com 19 e com 20 caracteres, e com nota Errei e `correct` falso (3); a nota
    não muda o XP do cartão de alternativas; soma vazia (0) e do seed (1.285); determinismo.
  - Nível: 0, 99, 100, 299, 300 e o seed; em cada fronteira de 2 a 50, `50 * N * (N - 1)` dá
    o nível N com 0, e 1 a menos dá o anterior com 1 faltando.

## Revisão (2026-12-24)

Veredito: nada bloqueia. Corrigido.

| Achado | O que foi feito |
|---|---|
| Ofensiva ignorava tentativa futura e o XP não | `totalXp` recebe `now`; com teste |
| A decisão do ATL-99 só entrava no ATL-100 | D-095 no ATL-99 e D-096 no ATL-100 |
| O ticket diz que cartão "Errei" não dá XP | Vale a D-043: exceção escrita no doc e na skill, e comentada no ATL-35 |
| Faltavam testes | Cartão esgotado com texto (0), erro que completa duas provas (80), contraprova com resposta certa |
| Trocar o `kind` de um item na reimportação muda o XP passado | Limite conhecido na D-096, anotado no ATL-84; não corrigido aqui |
| Na Explicação, `correct` decide entre 40 e 50 XP, e ninguém definiu o valor antes da nota | Pergunta em aberto na D-096, anotada no ATL-82 |
| Citações erradas | D-021 no lugar da D-013; D-083 para os erros futuros; item do `index.test.ts` retirado |
