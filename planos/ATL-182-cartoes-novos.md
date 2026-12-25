# ATL-182 · Cartões novos todo dia

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

Plano da rodada 4 (automática, D-089). As escolhas marcadas **decidida pela esteira,
revisar** seguem a recomendação, sem parar para perguntar. Implementa a D-111. Princípio:
D-118 (o app guia e nunca cria barreira). Vem depois do ATL-181 (D-119).

## 1. Problema

1. **Cartão nunca respondido não entra.** O bloco 4 só traz cartão vencido, e cartão sem
   revisão agendada nunca vence. Na simulação, 70 cartões importados e zero respondidos em
   6 semanas; o bloco 4 foi pulado todo dia.
2. **"Depois da leitura" sem registro de leitura.** Ler não grava tentativa (D-056, D-094):
   o Gregor não sabe se a fase Aprender foi feita.
3. **Limite por dia que não se renova a cada recarga.** O plano é refeito a cada resposta
   (D-099); sem contar o que já entrou hoje, cada plano novo traria mais 5.
4. **Ofensiva.** Com a Jane sem avaliar, do dia 27 em diante o bloco 2 fica vazio e a
   ofensiva zera; a D-111 esperava que os cartões novos resolvessem isso.

**Pronto quando:** o bloco 4 traz, depois dos vencidos e dentro do tempo dele, até
`NEW_CARDS_PER_DAY` cartões novos por dia de calendário, de Ofícios já tentados, com o Ofício
do bloco 2 primeiro e `reason`; refazer a sessão no mesmo dia não passa do limite; o teste da
simulação mede a ofensiva com os cartões; `docs/03` (seções 3, 4, 5 e 10) e `docs/06` atualizados.

## 2. O que foi verificado

1.1 Cartão vencido é só o que tem `card` com `dueAt` até hoje; `card: null` nunca vence
(`packages/core/src/planner/queue.ts:73-76`). O bloco 4 usa só `dueCards`
(`planner/order.ts:149-159`, `planner/session.ts:250-260`).
1.2 `memory` traz todo item não arquivado, com ou sem `memory_states` (left join,
`packages/db/src/queries/snapshot.ts:115-119`). `card: null` é "sem revisão agendada", não
"inédito": cartão visto só com a solução, ou sem nota, também fica `null`
(`types.ts:78-80`; `memory/review.ts:29-37`, `gradeOf` devolve `null`).
1.3 Depois da primeira resposta com nota, `schedule(null, …)` cria o cartão
(`memory/fsrs-adapter.ts:16`, D-081) e ele vira vencido pela regra de sempre; acerto de hoje
sai da fila até amanhã (`queue.ts:37-51`, D-092). Nada muda no FSRS.
2.1 A fase Aprender aparece só no Ofício sem nenhuma tentativa de qualquer tipo
(`planner/session.ts:80,136`; `triedSkillIds`, `planner/order.ts:39-40`). Ou seja: Ofício
tentado = leitura feita ou pulada, pelo que o Gregor já usa.
3.1 O plano gravado vale pelo hash do estado mais o dia (`packages/db/src/queries/plans.ts:21-23`)
e é refeito com a hora dele (`plans.ts:90`). Toda resposta muda o estado e gera plano novo.
3.2 O seed tem 5 cartões `card: null` em Ofícios tentados (produto 1, cadeia 1, máximos 2,
IPv4 1). Medido com `node -e` sobre `packages/core/test/fixtures/seed.json`. As tabelas do
seed em `planner/session.test.ts:41-80` (Completa e Curta) vão mudar.
4.1 O cenário (b) de `planner/session-simulation.test.ts:137-154` só responde o bloco 2 e
não atualiza `memory`; o teste da ofensiva para no primeiro dia sem bloco 2 (`:213-221`).
4.2 **Medido** (script temporário com `tsx` em `/tmp`, já apagado, que reproduz o cenário (b)
e emula a regra deste plano fora do `planSession`, aluno sempre certo, nota Bom, tudo o que
vence respondido, 10 cartões por Ofício):
- Intervalos do FSRS para um cartão sempre Bom: mesmo dia, 1 dia, ~8 dias, ~32 dias.
- Só cartões: ofensiva inteira até o dia 28; nada para responder no dia 29.
- Cartões e exercícios agendados: ofensiva inteira até o dia 33; nada no dia 34.
- Com 3 por dia: mesmo dia 33/34.
- O bloco 4 fica sem cartão em vários dias (ex.: 6 a 8): os cartões dos Ofícios tentados
  acabam em 2 dias (10 por Ofício, 5 por dia) e os próximos só vencem ~8 dias depois.

Pergunta em aberto: a seção "Pergunta para o Márcio" (item 4.2).

## 3. Opções

**1. O que é cartão novo.**
- **1A (recomendada):** item `kind: 'cartao'` de matéria ativa com `card: null` e sem
  tentativa hoje. Cartão visto só com a solução volta como novo amanhã (nunca entrou no FSRS).
  Risco baixo. Desfazer: trocar o filtro.
- 1B: só o inédito (sem tentativa nenhuma). Risco médio: cartão visto com a solução nunca
  mais entraria em lugar nenhum.

**2. Leitura feita ou pulada.**
- **2A (recomendada):** Ofício com alguma tentativa (`triedSkillIds`). O usuário novo
  continua com o bloco 4 pulado no plano do dia 0; depois da primeira resposta do bloco 2, o
  plano refeito (D-099) já traz os cartões daquele Ofício. Nenhum caso de borda muda. Risco baixo.
- 2B: também o Ofício do bloco 2 de hoje ainda sem tentativa (a leitura vem antes, na
  mesma sessão). Risco médio: quem pula o bloco 2 veria cartões do que nunca estudou, e muda
  o caso de borda do usuário novo.

**3. Contar "por dia".**
- **3A (recomendada):** limite de hoje = `NEW_CARDS_PER_DAY` menos os cartões distintos com
  tentativa hoje (até `now`, dia de calendário do fuso) e sem tentativa com nota antes de hoje.
  Assim o que ele respondeu hoje gasta o limite, e o plano refeito mostra só o que falta.
  Mesmo estado no mesmo dia, mesmo plano (D-099). Risco baixo.
- 3B: contar só os mostrados pelo plano. Risco alto: o plano não é guardado no core e mudaria a cada recarga.

**4. Ordem.**
- **4A (recomendada):** (1) Ofícios do bloco 2 de hoje, na ordem do bloco; (2) Ofícios
  aguardando, na ordem de `DaySession.waiting` (D-119: é estudo possível, D-118); (3) os outros
  Ofícios tentados (inclui Dominado), pela primeira tentativa, da mais antiga para a mais nova,
  desempate por `id`. Dentro do Ofício, por `itemId`. Um item da sessão por Ofício, separado do
  de vencidos; o mesmo Ofício pode aparecer nos dois, como no reforço. Risco baixo.
- 4B: só Ofícios do bloco 2. Risco alto: com todos aguardando (cenário b) não haveria cartão novo.

**5. Tempo.**
- **5A (recomendada):** os novos vão depois dos vencidos na mesma conta do bloco 4
  (`planPractice`, `MIN_PER_CARD` igual, sem número novo). O corte pelo teto tira os novos
  primeiro; o que não coube não vira crédito para amanhã. Curta usa o mesmo limite, só cabe
  menos. Bloco 4 com novos deixa de ser pulado; sem vencido nem novo, é pulado com
  "nenhum cartão vencido nem novo hoje". Risco baixo.
- 5B: reservar parte do bloco para os novos. Risco médio: atrasaria vencidos, contra a seção 4.

**6. Contrato.** **6A (recomendada):** nenhum campo novo; `SessionItem.reason` traz "N
cartões novos" mais a origem ("do Ofício da matéria nova de hoje", "de Ofício aguardando",
"de Ofício já estudado"), e `breakdown` marca os novos (ex.: `cartoesNovos`). A tela distingue
pelo `breakdown`. Risco baixo.

## 4. O que não fazer

- Gravar leitura como tentativa: contraria a D-056 e a D-013 (ler não conta).
- Mudar o FSRS, a nota ou o "acerto de hoje" para cartão novo: depois da primeira resposta
  ele é um cartão como os outros.
- Dar o tempo do bloco 2 vazio ao bloco 4: a seção 5 e a D-119 dizem que não se redistribui.
- Regra própria para a ofensiva aqui: a D-111 diz "sem regra própria"; ver a pergunta.
- Lista de exercícios do bloco 2 (ATL-184), divisão pelo peso (ATL-185), fixação (ATL-187),
  tela de cartões (ATL-41) e a rota `?due=true&kind=cartao` dos itens: fora deste ticket.

## 5. Recomendado

1A, 2A, 3A, 4A, 5A e 6A. Ficam no Gregor (a tela só mostra), não mudam tipos nem banco,
e cada uma usa dado que já existe no snapshot. **Decidida pela esteira, revisar.** Registro:
D-120 em `docs/06-decisoes.md`, com a medição do item 4.2.

Subtarefas:

1. **ATL-197 [Gregor] Cartões novos por dia no bloco 4.** `NEW_CARDS_PER_DAY = 5` em
   `params.ts` (hipótese, D-111); arquivo novo `planner/new-cards.ts` com a regra (1A a 4A)
   devolvendo os itens já ordenados e cortados pelo limite; `session.ts` passa vencidos mais
   novos ao `planPractice` e troca o motivo do bloco vazio; atualiza as tabelas do seed em
   `session.test.ts`; `docs/03` e D-120. Opus. Depende de: nada (ATL-181 já entrou).
2. **ATL-198 [Testes] Cartões novos e ofensiva seguindo o app.** Testes unitários e o
   cenário da simulação (seção 6). Sonnet. Depende de: ATL-197.

## 6. Impacto em docs e testes

- `docs/03-gregor.md`: seção 3 (cartão nasce pela sessão; nada muda no FSRS), seção 4
  (ordem do bloco 4), seção 5 (tabela do bloco 4, motivo do bloco vazio, limite por dia;
  nota no caso do usuário novo: o plano refeito depois da primeira resposta já traz os
  cartões), seção 10 (`NEW_CARDS_PER_DAY`). `docs/06`: D-120, que completa a D-111 (a linha da D-111 fica como está).
- Quebram no ATL-197: tabelas Completa e Curta do seed (`session.test.ts:41-80`), porque os
  5 cartões novos do seed entram. O teste de `params` copia `params.ts` inteiro e não quebra.
- Faltam no ATL-198, em `planner/new-cards.test.ts` e `session.test.ts`: limite de 5 com 10
  novos; refazer depois de responder 2 mostra os 3 que faltavam e, depois de 5, nenhum; dia
  seguinte, mais 5; cartão visto só com a solução gasta o limite de hoje e volta amanhã;
  Ofício sem tentativa não entra; matéria arquivada não entra; ordem bloco 2, aguardando,
  outros; vencidos antes, e o corte pelo teto (13 na Completa, 6 na Curta) tira os novos
  primeiro; usuário novo com o bloco 4 pulado; cartão respondido com Bom ganha cartão do FSRS
  e no outro dia só volta se vencer; `rng` não muda quais entram.
- Simulação (`session-simulation.test.ts`): uma segunda corrida de 6 semanas, sem mexer na
  do ATL-196, com 10 cartões por Ofício, em que o aluno segue a sessão inteira: responde, com
  acerto e nota Bom, o que os blocos 1, 2, 3 e 4 trouxeram, e `memory` é atualizada com
  `gradeOf` e `schedule`. Prova: (a) todo cartão de Ofício tentado é respondido ao menos uma vez;
  (b) o bloco 4 só é pulado em dia sem cartão vencido nem novo possível; (c) a ofensiva é
  `day + 1` até o primeiro dia sem nada em bloco nenhum, e esse dia vem depois do primeiro dia
  sem bloco 2 (os cartões esticam a ofensiva); (d) o teste escreve esse dia e o motivo
  (os 4 blocos pulados). Pela medição (item 4.2) a ofensiva **ainda zera** por volta do
  dia 34: o aluno sempre certo e a Jane sem avaliar deixam tudo com intervalo longo
  (~8 e ~32 dias) e não há conteúdo novo. O critério "não perde a ofensiva nas 6 semanas" só
  fecha com uma decisão do Márcio (abaixo); o teste não força o resultado mexendo no cenário.

## Pergunta para o Márcio

**Ofensiva no cenário "a Jane nunca avalia".** Com o ATL-181 e os cartões novos, quem segue o
app mantém a ofensiva até perto do dia 34 (antes, 27). Depois disso não há nada para
responder: tudo foi acertado, o FSRS só pede revisão em ~8 e ~32 dias, e não entra conteúdo
novo. Opções: (a) aceitar: o caso é extremo (6 semanas sem nota da Jane), e os avisos do
ATL-192 já pedem nota e conteúdo; o teste registra o limite; (b) ticket novo de "prática
livre": com a sessão vazia, o Gregor oferece revisar antes da hora os itens com menor
recuperabilidade, o que conta como tentativa (regra nova, mexe no uso do FSRS); (c) baixar
`NEW_CARDS_PER_DAY` para 3: medido, espalha melhor o bloco 4, mas não muda o dia em que zera.
**Recomendação:** (a) neste ticket, e (b) como ticket novo se você quiser a garantia.

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: pode seguir, com as correções abaixo, que valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| Cartão visto só com a solução (ou sem nota) volta como novo todo dia na frente, e os outros do Ofício nunca chegam | importante | Dentro do Ofício: cartão **nunca tentado** antes do já visto; entre os vistos, a tentativa mais antiga primeiro; empate por `itemId`. Teste: 5 cartões sempre vistos com a solução não seguram os outros |
| Limite pode ficar negativo (duas abas, mais de 5 respondidos hoje) | importante | `Math.max(0, NEW_CARDS_PER_DAY − respondidos hoje)`. Teste: mais de 5 respondidos hoje dá zero novos |
| Falta teste da virada do dia no fuso | importante | No ATL-198: cartão visto às 22h de São Paulo (01h UTC do dia seguinte) gasta o limite do dia local; às 00h30 locais o limite está renovado |
| "Nenhum caso de borda muda" não se sustenta: Ofício Dominado com cartão nunca respondido traz o bloco 4 | importante | Frase retirada. Em `docs/03-gregor.md` (seção 5, casos de borda), "tudo Dominado e nada vencido" passa a "nada vencido nem cartão novo". Teste no ATL-198 com um Ofício Dominado e um cartão `card: null` |
| Ofício aguardando nunca tentado | menor | O filtro "já tentado" vale para os três grupos, antes de ordenar |
| Caminho do ATL-187 (fixação no bloco 4) | menor | `new-cards.ts` devolve a lista ordenada à parte; `session.ts` junta "vencidos, depois novos", com lugar para a fixação entrar entre os dois. A contagem de "tentado hoje" sai numa função exportada no core. O custo por item fica para o ATL-187 |
| Motivo do bloco vazio do usuário novo | menor | "cartões novos aparecem depois da primeira resposta" |
| Critério "a tela de cartões (ATL-41) mostra os novos" sem dono | menor | Passa para o ATL-41 (tela, do Márcio); aqui só o `breakdown` serve de base |
| Skill e lista de parâmetros | menor | Uma frase na "Sessão do dia" de `.claude/skills/atelie-gregor/SKILL.md`; `NEW_CARDS_PER_DAY` na lista da seção 10 do `docs/03-gregor.md` |
| `reason` diferente do texto do ticket | menor | A D-120 diz que o motivo agrupa ("N cartões novos" e de onde vêm) em vez de um por cartão, e por quê |
| Pergunta: ofensiva ainda zera por volta do dia 34 no cenário "a Jane nunca avalia" | — | Vale a recomendação (a): aceitar neste ticket; o teste registra o dia e o motivo. A prática livre (b) vira sugestão de ticket novo para o Márcio decidir |
