# ATL-139 · Fase Aprender no Gregor: quando aparece e quanto dura

Estado: aprovado em 2026-12-24 pela regra da rodada automática (D-089); o Márcio ainda não leu

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**.

## 1. Problema

A D-052 criou a fase Aprender: quem nunca viu o Ofício lê o texto de estudo antes da
prova. A `planSession` (ATL-34) ainda não sabe dela. Falta decidir:

1. **Quanto dura**, sem aumentar o bloco 2.
2. **Quando aparece**, e o que é "novo": hoje a sessão chama de "Ofício novo" também o que
   já foi tentado e ainda não tem prova.
3. **Como o Gregor sabe que há texto de estudo.** O snapshot não diz.
4. **Onde a fase fica na saída**, com o motivo.
5. **Como testar "não dá XP nem ofensiva"** antes de o ATL-35 criar essas contas.

**Pronto quando:** Ofício aberto, sem tentativa e com texto sai no bloco 2 com a fase, os
minutos e o motivo; sem texto, sai sem a fase e com o motivo; Ofício já tentado não a tem;
os minutos do bloco não mudam; bordas e determinismo têm teste.

## 2. O que foi verificado

- 1.1 O tempo do Ofício vai de 10 a 40 min (`packages/db/src/schema/skills.ts`,
  `skills_estimated_minutes_range`). No estudo parcial pode cair a 1 min
  (`packages/core/src/planner/session.test.ts`, "mais matérias que minutos").
- 1.2 O texto tem até 6.000 caracteres de explicação, 2.000 de orientações e 10 dúvidas de
  até 1.200 (`packages/db/src/import/schema.ts`, `studySchema`).
- 1.3 Nenhuma linha do `docs/02-ciencia.md` traz a duração nem o limite da metade: os dois
  são inferência, sem C-xx.
- 2.1 `orderNewMaterial` separa só "em andamento" (tem prova) de "Ofício novo, já
  desbloqueado" (`packages/core/src/planner/order.ts:71`).
- 2.2 `StateSnapshot.attempts` traz todas as linhas de `review_logs`, com cartão, solução
  vista e item arquivado (`packages/db/src/queries/snapshot.ts`).
- 3.1 As colunas do ATL-123 já existem: `study_explanation`, `study_recommendations_json`,
  `study_guidance` e `study_faq_json` (`packages/db/src/schema/skills.ts`). **Não falta
  migration.** A consulta do snapshot não as lê.
- 3.2 Nenhum arquivo do seed preenche `study_*`. No `seed.json`, os Ofícios sem tentativa
  são Otimização, Modelo em camadas TCP/IP e Divisão em sub-redes.
- 4.1 `SessionItem` tem `minutes`, `reason` e `breakdown`; `plan_items` guarda os três e não
  tem coluna para a fase (`packages/db/src/schema/plan_items.ts`). A rota que grava o plano
  é o ATL-81, ainda a fazer.
- 5.1 `xpOf` e `streak` não existem no código: são o ATL-100 e o ATL-99. Os dois recebem só
  tentativas (`docs/03-gregor.md`, seções 6 e 7).

## 3. Opções

### Item 1: duração

- **1A (recomendada):** `LEARN_MINUTES = 10`, limitada à metade do tempo do Ofício na sessão
  (`LEARN_MAX_SHARE = 0.5`), arredondada para baixo. Os dois são hipótese. Ofício de 25 min:
  10 de leitura e 15 de prática; parcial de 13: 6 e 7; de 10: 5 e 5. A fase sai **de
  dentro** dos minutos do Ofício: `minutes` e o total do bloco não mudam. Se der 0 (Ofício
  com 1 min), não há fase, e o motivo diz. Risco baixo: dois números em `params.ts`.
- **1B:** 10 min fixos. Num Ofício de 10 min não sobraria prática.
- **1C:** somar a fase ao tempo do Ofício. Tira outro Ofício do bloco e muda o ATL-34.

### Item 2: quando aparece

- **2A (recomendada):** Ofício que entrou no bloco 2 e não tem **nenhuma linha** em
  `attempts`, seja certa, errada, cartão ou com solução vista. É o texto da D-052. A ordem do
  bloco não muda. O motivo passa a separar três casos: "Ofício em andamento" (tem prova),
  "Ofício já começado, ainda sem prova" e "Ofício novo, sem nenhuma tentativa" (texto do
  ticket). Quem só leu e não respondeu nada vê a fase de novo na sessão seguinte: ler não é
  gravado (D-056). Risco baixo.
- **2B:** Ofício sem prova. Repetiria a leitura para quem já praticou; contraria a D-052.

### Item 3: saber se há texto

- **3A (recomendada):** `SkillState` ganha `hasStudy: boolean`, calculado na consulta do
  snapshot. É `true` se houver explicação, orientações, ao menos uma recomendação ou ao menos
  uma dúvida; lista vazia e texto só com espaços não contam. O texto não sai do banco. Sem migration; o fixture é
  exportado de novo. Risco baixo.
- **3B:** o app decide na tela. O Gregor reservaria tempo para uma leitura que não existe.

### Item 4: onde fica na saída

- **4A (recomendada):** `SessionItem` ganha `learnMinutes: number`, a parte de `minutes`
  que é leitura; 0 = sem a fase, e sempre 0 nos blocos 1, 3 e 4. O motivo entra no `reason`
  do Ofício: "fase Aprender: 10 min de leitura antes da prova", "sem fase Aprender: o Ofício
  não tem texto de estudo" ou "sem fase Aprender: o tempo é curto demais". Sem texto e com 1 min, vale "não tem texto". Ofício já tentado
  não ganha frase. **Risco registrado:** `plan_items` não tem coluna para o número. A rota
  devolve o valor certo, mas quem reler o plano do banco só terá a frase. O ATL-81 decide
  se cria a coluna; fica anotado lá. Risco baixo.
- **4B:** um quinto bloco, ou um `SessionItem` só da leitura. Quebra os 4 blocos fixos
  (D-024), e o mesmo Ofício apareceria duas vezes.
- **4C:** guardar em `breakdown`, que já tem coluna. Ele é só para auditar a ordenação.

### Item 5: XP, ofensiva e domínio

- **5A (recomendada):** testar agora o que existe. Domínio: com a fase no plano, `mastery`
  segue em 0 dimensões. XP e ofensiva: a única entrada deles é a tentativa, então o teste
  garante que o Ofício com a fase sai com `itemIds` vazio e que planejar não altera
  `attempts`. **Os testes diretos com `xpOf` e `streak` ficam para o ATL-99 e o ATL-100**,
  anotados lá. **O critério "um teste para cada um dos três" não fica atendido por completo
  até o ATL-99 e o ATL-100**, que vêm a seguir.
- **5B:** criar `xpOf` e `streak` aqui. Antecipa o ATL-35.

## 4. O que não fazer

- Tela da fase, rota ou texto de estudo no seed (ATL-129).
- Migration, dependência nova, ou gravar que o texto foi lido.
- Nivelamento "já sei" (ATL-125): só a nota no doc.
- Mudar a ordem, o corte ou os minutos do bloco 2.
- Estimar a leitura pelo tamanho do texto: mais uma conta sem dado de uso.

## 5. Recomendado

As opções A: cumprem a D-052 e o ticket sem mexer no que o ATL-34 fechou.

**Commits, em ordem:**

1. **ATL-146 · Regra da fase Aprender e parâmetros** (Opus). `params.ts`, `types.ts`,
   `planner/order.ts` (os três motivos), `planner/session.ts` (a fase), `hasStudy` na
   consulta do `db`, fixture, testes da regra, docs e D-094. Leva este plano.
2. **ATL-147 · Bordas, determinismo e leitura que não conta** (Opus). Testes, e a correção
   do que acharem. Depende de: 1.

## 6. Impacto em docs e testes

- **Docs (ATL-146):** `docs/03-gregor.md` (tipos; seção 4, os três motivos; seção 5, a fase,
  com a nota de que o nivelamento do ATL-125 fará quem marcar "já sei" pulá-la; seção 10,
  os dois números), `docs/04-dados.md` (`hasStudy` sai das colunas `study_*`),
  `docs/07-glossario.md` (fase Aprender) e `docs/06-decisoes.md` (D-094).
- **Jira:** ATL-81 (a coluna que falta em `plan_items`), ATL-99 e ATL-100 (teste direto de
  que a fase não conta) e ATL-129 (usar `learnMinutes`).
- **Testes que mudam de propósito:** o motivo em `order.test.ts:84`; a forma do
  `SkillState` em `fixture.test.ts` e `snapshot.test.ts`; `makeSkill` ganha
  `hasStudy: false`; o `seed.json` ganha `hasStudy: false` nos Ofícios.
- **Testes novos, com datas fixas:**
  - ATL-146: sem tentativa e com texto, 10 min de 25, com `minutes` igual; sem texto, 0 e o
    motivo; com prova, 0 e sem frase; uma tentativa errada, um cartão ou uma solução vista,
    cada um sozinho, tira a fase; tentativa em outro Ofício não tira; os três motivos;
    `hasStudy` no banco com cada campo sozinho, sem nenhum e com listas vazias.
  - ATL-147: usuário novo nos dois modos (10 e 10; 6 e 6); bloco curto com estudo parcial;
    Ofício de 10 min (5) e de 1 min (0, com motivo); vários novos no bloco, com e sem texto;
    a sessão com e sem texto só difere em `learnMinutes` e `reason`; `learnMinutes` 0 nos
    blocos 1, 3 e 4; número trocado em `params` muda a fase; determinismo e entrada em outra
    ordem; `mastery` em 0 dimensões, `itemIds` vazio e `attempts` intacto; no dia seguinte,
    sem tentativa, a fase volta.

## Revisão (2026-12-24)

Veredito: nada bloqueia. Corrigido.

| Achado | O que foi feito |
|---|---|
| Critério de XP e ofensiva não é testável antes do ATL-35 | Declarado como não atendido por completo na D-094, no plano e no Jira; teste direto no ATL-99 e no ATL-100 |
| Texto só com espaços ligaria a fase | A consulta apara espaços, tabs e quebras de linha; com teste |
| Sem texto e com 1 min, dois motivos possíveis | Vale "não tem texto de estudo"; com teste |
| Teste "com prova" sem a tentativa da prova | A tentativa entra no teste |
| "Ler não grava tentativa" citava a D-013; duração parecia vir da C-01 | D-056; inferência, sem C-xx |
