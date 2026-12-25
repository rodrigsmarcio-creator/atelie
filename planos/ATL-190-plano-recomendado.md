# ATL-190 · Plano de estudo recomendado e plano personalizado no Gregor

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

## 1. Problema
1. **Não existe plano recomendado como escolhas.** Hoje só há `planSession(state, mode)` com dois modos fixos (Completa e Curta); a janela da D-117 precisa mostrar tempo total, matérias e minutos por método (leitura, exercícios, revisões, cartões), cada um com o motivo.
2. **A sessão não aceita o plano do aluno.** Não há como pedir "30 min de Cálculo e História, 15 de leitura e 15 de exercícios" e receber a sessão dentro disso.
3. **Nada pode ser recusado (D-118).** Valor estranho (0 min, matéria arquivada ou que não existe, minutos negativos, tempo enorme) é ajustado com motivo; o que ficou de fora vira aviso curto, sem bloquear.
4. **Sem plano personalizado, nada muda.** Plano vazio é o recomendado; os testes de hoje e as simulações da D-120 e da D-123 continuam iguais.
5. **O plano vale o dia (D-099).** O mesmo estado com o mesmo plano escolhido, no mesmo dia, dá a mesma sessão; a gravação é do ATL-191.

**Pronto quando:** `recommendPlan` e `planSession(state, mode | CustomPlan)` existem, o exemplo do Márcio dá a sessão do item 2.4, o plano vazio sai igual ao recomendado, os testes antigos passam sem mudança e `docs/03` (Entrada e saída e seção 5) descreve as regras.

## 2. O que foi verificado
1.1 O modo só escolhe os tetos dos blocos: `packages/core/src/planner/session.ts:354-355`; tetos escritos à mão em `packages/core/src/params.ts:91-103` (115 e 58 min, D-038).
1.2 Leitura é a fase Aprender, de dentro dos minutos do Ofício do bloco 2: `session.ts:77-98` e `:189-199`; limite `LEARN_MINUTES` 10 e `LEARN_MAX_SHARE` 0,5 em `params.ts:109-111`.
1.3 Os 4 blocos: revisão vencida (bloco 1, `session.ts:376-392`), matéria nova (bloco 2, `:442-454`), reforço (bloco 3, `:402-419`), cartões vencidos e novos (bloco 4, `:421-441`). O tempo de um bloco vazio não vai para outro (`docs/03-gregor.md:521-523`).
1.4 A divisão por matéria já aceita `{ rotation: false }` (`packages/core/src/planner/split.ts:26-30`, `:140-141`), mas a sessão chama sem opção (`session.ts:184`). O motivo da fatia diz "pelo peso N da matéria" (`split.ts:236-238`).
1.5 `studyList(skill, state, minutes, rng?)` recebe só os minutos de exercício (`planner/study-list.ts:76-81`, D-122).
2.1 Matéria arquivada: "a sessão não agenda nada dela, mas os Ofícios valem como pré-requisito" (`packages/core/src/types.ts:92-97`); todos os blocos filtram por ela (`planner/queue.ts:30-31`, usado por `newMaterialCandidates` em `planner/order.ts:51-56`). O Gregor não recebe o nome da matéria (`types.ts:92-97`).
2.2 O peso da matéria também entra na ordem do bloco 2 (`planner/order.ts:76-82`): trocar o peso no estado mudaria a ordem e o motivo.
2.3 `DaySession` (`types.ts:226-233`) não tem lugar para o plano nem para avisos; `SessionMode` é `'completa' | 'curta'` (`types.ts:178`).
2.4 Exemplo do Márcio, pela regra recomendada (seção 5), com pesos 60/40 e dois Ofícios nunca feitos, com texto, de 30 e 20 min: bloco 2 = 30 min, sem rodízio, piso `min(10, 30 ÷ 2)` → 18 e 12 (`split.ts:205`, `byWeight` em `:36-49`); o primeiro Ofício de cada matéria entra parcial (`fillSlices`, `split.ts:264-282`); leitura 15 pelos minutos dos Ofícios → 9 e 6; exercícios 9 e 6, que a lista enche pelo que falta provar (conceitual primeiro, 2 min cada: 4 e 3 itens). Blocos 1, 3 e 4 pulados com "fora do plano escolhido".
5.1 A rota grava o plano pelo hash de estado, dia, `mode` e `params` (`packages/db/src/queries/plans.ts:21-24`) e refaz a sessão com a hora do plano (`:90`); `plans.mode` é enum `completa | curta` (`packages/db/src/schema/plans.ts:14`); a rota só aceita `mode` (`apps/web/app/api/session/route.ts:9`).

## 3. Opções
**1A (recomendada) — o recomendado é lido da sessão.** `recommendPlan(state, mode)` monta a sessão do modo e devolve os minutos **reais** dela: leitura = soma de `learnMinutes`; exercícios = bloco 2 − leitura; revisões = bloco 1 + bloco 3; cartões = bloco 4; matérias = minutos do bloco 2 por matéria; total = soma. Completa e Curta são os dois pontos de partida. Não muda a sessão. Risco baixo. Desfaz apagando a função.
**1B — o recomendado mostra os tetos (115 ou 58).** Mostraria "45 min de revisões" com 3 exercícios vencidos. Contraria D-118 (guiar com a verdade).

**2A (recomendada) — o plano vira orçamento por bloco, reusando o que existe.**
- Leitura + exercícios = teto do bloco 2; revisões = blocos 1 e 3, divididos 1:2 pelos tetos da Completa (`byWeight([15, 30], R)`), e o que o bloco 1 não usar vai ao 3 (só nesse sentido, porque o 3 é calculado depois); cartões = bloco 4. O reforço fica em "revisões": é rever o que já foi estudado; "exercícios" é a lista do bloco 2, que busca prova nova.
- Matérias escolhidas: as outras entram como arquivadas num estado copiado (2.1), então a sessão inteira (revisões e cartões também) fica só nelas e os pré-requisitos continuam valendo. A divisão usa `rotation: false`. Com minutos por matéria, eles são o peso da divisão (não o peso do estado, 2.2) e o motivo diz "N min escolhidos".
- Leitura no plano personalizado: o orçamento de leitura é repartido pelos minutos dos Ofícios do bloco 2 que têm texto (`byWeight`), sem `LEARN_MINUTES` nem `LEARN_MAX_SHARE` (a escolha é do aluno); leitura sem Ofício com texto vira exercício do mesmo Ofício, com aviso. O tempo só passa de um método para outro dentro do mesmo bloco.
- Sem plano personalizado, o caminho é o de hoje, sem tocar nos números. Risco médio (mexe em `planSession`; os testes atuais seguram). Desfaz revertendo o commit.
**2B — sessão nova à parte, só para o plano personalizado.** Duplicaria a regra dos 4 blocos; as duas iam divergir.

**3A (recomendada) — normalização com motivo, nunca erro.** Antes de montar: minutos não finitos ou negativos → 0; frações → para baixo; acima de `PLAN_MAX_MINUTES` (novo em `params.ts`, HIPÓTESE 240: o dobro da Completa arredondado, sem C-xx) → o teto. Matéria repetida, inexistente ou arquivada sai, com motivo; lista vazia depois disso = matérias do recomendado. Método ausente com algum método dado = 0; nenhum método dado = os minutos do recomendado escalados ao total (`byWeight`). Total ausente ou 0 = soma dos métodos; métodos que não somam o total são escalados ao total, com "métodos ajustados de 40 para 30 min". Minutos por matéria só valem se todas as escolhidas têm minutos maiores que 0; senão, divisão pelo peso, com motivo.
**3B — recusar com erro.** Contraria D-118.

**4A (recomendada) — avisos contra o recomendado.** `DaySession.notices: string[]`: o que o recomendado do mesmo modo traria nos blocos 1, 3 e 4 e o plano escolhido deixou de fora, por bloco, com a sugestão ("12 revisões vencidas ficaram de fora: com 24 min de revisões elas entram"); leitura sem texto; matéria escolhida sem Ofício para hoje; sessão menor que o tempo escolhido ("sobram N min"). Vazio no recomendado.
**4B — avisos contra tudo o que está vencido.** O próprio recomendado já corta pelo teto; avisaria sempre.

**5A (recomendada) — plano vazio e plano igual ao recomendado são o recomendado.** Depois da normalização, se as escolhas forem iguais às do `recommendPlan` do mesmo modo (total, matérias com minutos, métodos), `planSession` devolve a sessão do modo. Assim "Começar" sem mexer, ou mexer e voltar, dá a sessão sugerida. `CustomPlan.mode?` (padrão `completa`) diz de qual recomendado partir e vai em `DaySession.mode`, sem mudar o enum do banco.
**5B — sem comparação.** O recomendado devolvido como plano sairia diferente (divisão sem rodízio e revisões redivididas 1:2).

**6A (recomendada) — determinismo e D-099 no contrato.** `DaySession.plan` traz o plano aplicado (já normalizado, com `source: 'recomendado' | 'personalizado'`). Mesma entrada, mesma saída; o ATL-191 põe `plan` no hash e grava a escolha do dia. O Gregor não guarda nada.

## 4. O que não fazer
- Trocar o peso da matéria no estado para dividir pelos minutos escolhidos: muda a ordem do bloco 2 e o motivo (2.2).
- Dar o tempo de um bloco vazio a outro bloco fora do mesmo método: contraria D-038 e mudaria o recomendado.
- Calcular a Curta a partir da Completa ou mudar os tetos: D-038 pede os números escritos à mão.
- Gerar ou gravar plano no Gregor, ou mudar `plans.mode`: é do ATL-191.
- Pedir confirmação ou devolver erro por plano estranho: D-118.
- Mexer em tela: a janela é o ATL-193.

## 5. Recomendado
1A, 2A, 3A, 4A, 5A e 6A: reusam `splitByWeight`, `fillSlices`, `studyList` e os blocos de hoje (simples antes de abstrato), não recusam nada (D-118) e deixam o caminho sem plano intacto. Contrato comum:

```ts
type StudyMethod = 'leitura' | 'exercicios' | 'revisoes' | 'cartoes';
interface PlanChoice { minutes: number; reason: string[] }
interface StudyPlan {
  source: 'recomendado' | 'personalizado';
  minutes: number;
  subjects: (PlanChoice & { subjectId: ULID })[]; // minutos do bloco 2
  methods: Record<StudyMethod, PlanChoice>;
  reason: string[];
}
interface CustomPlan {
  mode?: SessionMode;
  minutes?: number;
  subjects?: { subjectId: ULID; minutes?: number }[];
  methods?: Partial<Record<StudyMethod, number>>;
}
recommendPlan(state, mode: SessionMode) -> StudyPlan
planSession(state, plan: SessionMode | CustomPlan, rng?) -> DaySession // + plan, notices
```

Subtarefas, em ordem:
1. **ATL-214 [Gregor] Plano recomendado com escolhas editáveis.** Tipos acima, `recommendPlan`, `DaySession.plan` (recomendado) e `notices: []` no caminho de hoje; motivos de cada escolha tirados dos blocos e das fatias. Opus. Depende de: nada.
2. **ATL-215 [Gregor] planSession aceita o plano personalizado.** Normalização (3A) com `PLAN_MAX_MINUTES`, estado só com as matérias escolhidas, tetos por método (2A), leitura repartida, motivo "fora do plano escolhido" no bloco com 0 min, avisos (4A) e comparação com o recomendado (5A). Opus. Depende de: ATL-214 (tipos e `recommendPlan`).
3. **ATL-216 [Testes] Plano do Márcio, avisos e determinismo.** Exemplo do item 2.4, plano sem revisões com aviso, plano vazio e plano igual ao recomendado, cada ajuste de 3A, matéria escolhida sem Ofício, `expectDeterministic`. Sonnet. Depende de: ATL-215.

Decidido pela esteira, revisar: tudo acima, em linhas novas de `docs/06-decisoes.md` (próximo número livre no commit de cada subtarefa: a do contrato no ATL-214, a das regras do plano personalizado no ATL-215). Pergunta aberta para o Márcio: releitura (ver a resposta da sessão); até a resposta, vale a recomendação.

## 6. Impacto em docs e testes
- `docs/03-gregor.md`: "Entrada e saída" ganha os tipos; seção 5 ganha "Plano recomendado" (ATL-214) e "Plano personalizado" (ATL-215); a linha "O plano personalizado (ATL-190) usa as duas" vira a regra.
- `params.ts` e seção 10: `PLAN_MAX_MINUTES` (ATL-215).
- Testes atuais: nenhum muda; `DaySession` só ganha campos. As simulações (`session-simulation.test.ts`) e `packages/db` (`plans.test.ts`) devem passar iguais: a prova de que o caminho sem plano não mudou.
- Testes novos: `recommendPlan` com o fixture `seed.json` nos dois modos (ATL-214); o resto no ATL-216.

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: corrigir antes; as correções abaixo são certas e valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| Arquivar as matérias não escolhidas numa cópia estoura a cota de cartões novos (D-120), muda a ordem do bloco 2 (`unlocksCount`) e tira revisões de pré-requisito | importante | Não arquivar. O plano personalizado filtra os candidatos e as filas pelas matérias escolhidas; a cota de cartões novos, os `unlocks` e os pré-requisitos usam o estado original. Teste: 5 cartões novos de outra matéria hoje continuam gastando a cota |
| Minutos escolhidos por matéria batiam no piso da D-123 sem aviso | importante | No modo personalizado o piso não vale para os minutos escolhidos (D-118); `split.ts` ganha o motivo "N min escolhidos". Entra no ATL-215 e na seção 6; a decisão nova refina a D-123 |
| "O tempo não muda de bloco" (D-038, `docs/03`) quebrado sem registro | importante | A exceção (revisões repartidas entre os blocos 1 e 3, sobra do 1 vai ao 3) fica escrita no `docs/03` e a decisão nova refina a D-038 |
| Leitura ambígua e releitura sem regra | importante | No plano personalizado a leitura vai para os Ofícios do bloco 2 com texto, inclusive os já começados, com o motivo "releitura" (opção A, decidida pela esteira, revisar; refina a D-094: sem `LEARN_MINUTES` nem `LEARN_MAX_SHARE` quando ele escolhe). A leitura de cada Ofício nunca passa dos minutos dele; o que passar vira exercício do mesmo Ofício, com aviso. No plano recomendado nada muda |
| Aviso sugeria algo que não resolve (revisões de matéria não escolhida) | importante | Avisos separados: o que ficou de fora por matéria não escolhida ("inclua a matéria") e o que ficou por falta de minutos ("com N min de revisões elas entram") |
| "Começar" sem mexer podia não dar a sessão recomendada (rodízio, `now` mudando) | importante | Contrato: "Começar" sem mexer manda só o modo, sem `CustomPlan`. `recommendPlan` lista a matéria em descanso com 0 min e motivo, e a comparação com o recomendado ignora as de 0 min e é feita antes de trocar minutos por peso. Teste na Curta com rodízio |
| Zero em tudo deixava a sessão vazia; teto só por método | importante | Total e métodos que dão 0 viram o recomendado do modo, com motivo. `PLAN_MAX_MINUTES` corta o total depois da soma |
| Hash do ATL-191 não pode usar `DaySession.plan` (muda com o `now`) | importante | Contrato escrito: o hash leva o `CustomPlan` recebido, em forma canônica, ou nada sem plano (D-099) |
| Motivo de minutos que ele não recebe | menor | Aviso quando a soma das matérias difere de leitura + exercícios |
| Chamada circular `recommendPlan` ↔ `planSession` | menor | Função interna que tira o plano de uma sessão já montada; o recomendado da comparação é montado sem `rng` |
| Planos gravados hoje refazem uma vez depois do merge (`PLAN_MAX_MINUTES` em `copyParams`) | menor | Registrado na decisão nova |
| Testes que faltam; ATL-215 sem teste próprio | menor | ATL-215 leva os testes da sua regra; o ATL-216 acrescenta: cota de cartões novos com outra matéria feita hoje, leitura maior que o Ofício com texto, plano igual ao recomendado na Curta com rodízio, `{ minutes: 0 }`, plano sem `mode` na Curta (o ATL-193 manda o `mode`) |
| Citação `docs/03:521-523`; glossário | menor | Citação corrigida (`:531-533`); `docs/07` ganha "plano recomendado", "plano personalizado" e os quatro métodos (leitura, exercícios, revisões = blocos 1 e 3, cartões = bloco 4) |
| Pergunta (releitura) | — | Vale a opção A até o Márcio responder; vai para o resumo da rodada |
