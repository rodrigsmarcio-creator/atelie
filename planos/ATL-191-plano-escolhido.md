# ATL-191 · API do plano recomendado e do plano escolhido do dia

Estado: aprovado em 2026-12-27 pelo Claude Duet, aprovador da rodada (D-089), com as correções da revisão. Decisões tomadas pela esteira (D-089): **tomada pela esteira, revisar.**
Revisores pela D-086: **2** (mexe em `packages/db`), com a validação independente no fim.

## 1. Problema
1. **A tela não recebe as opções.** `GET /api/session` devolve a sessão com `plan` e `notices`, mas não as matérias com nome (o Gregor não tem o nome, D-123), os tempos possíveis nem os métodos que a janela da D-117 mostra.
2. **Não há onde guardar a escolha.** Não existe rota nem lugar no banco para o plano do aluno; recarregar perderia a escolha.
3. **O plano vale o dia (D-099).** A escolha precisa sobreviver às respostas do dia (o estado muda a cada uma), ser trocada no mesmo dia e sumir na virada.
4. **Nada é recusado (D-118).** Só entrada malformada vira erro; escolha estranha é ajustada pelo Gregor, com motivo.

**Pronto quando:** o GET traz recomendado, escolha do dia e opções; `PUT /api/session/plan` guarda e devolve a sessão; os testes da seção 6 passam e os de hoje passam sem mudança.

## 2. O que foi verificado
1.1 A rota só lê `mode`, obrigatório: `apps/web/app/api/session/route.ts:9`; sem ele, 400 (`route.test.ts:47`).
1.2 `recommendPlan(state, mode)` e `planSession(state, SessionMode | CustomPlan)`: `packages/core/src/planner/session.ts:719-735`; tipos em `packages/core/src/types.ts:244-269`; métodos em `planner/plan.ts:23` (`METHODS`); teto `PLAN_MAX_MINUTES = 240` em `packages/core/src/params.ts:108`.
1.3 O nome da matéria está só no banco (`packages/db/src/schema/subjects.ts:12`, `archivedAt` em `:19`); o snapshot lê só `id`, `weight`, `archivedAt` (`queries/snapshot.ts:93`).
2.1 `settings` é chave-valor aberto, chaves validadas pelo Zod na borda: `docs/04-dados.md:422-431`, `schema/settings.ts`; `setSetting` grava ou troca (`queries/settings.ts:40`).
2.2 `PUT /api/settings` aceita só `tema` e `fuso_horario` (`strictObject`, `apps/web/app/api/settings/route.ts:12-14`): uma chave nova não fica exposta ali.
2.3 `plans` é imutável e uma linha por hash de estado (`queries/plans.ts:21-24`, `:53-55`; D-063): cada resposta do dia gera linha nova, então a escolha não cabe nela.
2.4 Migrations recentes à mão porque o `drizzle-kit` recriava tabelas (`docs/04-dados.md:468-484`, D-124, D-125).
3.1 O hash leva `{ day, mode, params, state }` (`plans.ts:23`); a sessão é refeita com a hora do plano (`:90`). D-128 manda o hash levar o `CustomPlan` recebido em forma canônica, ou nada sem plano, e "Começar" sem mexer manda só o modo.
3.2 Dia = calendário do fuso de `settings` (`plans.ts:22`, `getTimezone` em `settings.ts:35`).
4.1 Erro único `{ error: { code, message } }` (`apps/web/lib/api-pedido.ts`): outra origem 403 `origem_recusada` (`:21`, D-097), tipo de conteúdo 415 `tipo_invalido`, JSON ruim 400 `json_invalido`, chave estranha 400 `campo_desconhecido`, tipo ou valor errado 400 `entrada_invalida` (`:58-96`).
4.2 Relógio falso já usado nos testes de rota: `vi.useFakeTimers({ toFake: ['Date'] })` (`app/api/review/route.test.ts:13`).

## 3. Opções
**1A (recomendada) — o GET ganha `recommended`, `chosen` e `options`.** Corpo de hoje mais: `recommended` = `recommendPlan` do `mode` da busca; `chosen` = o `CustomPlan` do dia ou `null`; `options` = matérias ativas com `subjectId` e `name` (em ordem de nome), `minutes` com o total recomendado de Completa e de Curta e `max` (`PLAN_MAX_MINUTES`), e `methods` (`METHODS`). O `mode` segue obrigatório (nada quebra). Risco baixo. Desfaz tirando os campos.
**1B — rota à parte só das opções.** Duas chamadas e dois snapshots na abertura da janela; a tela teria de juntar.

**2A (recomendada) — chave `plano_do_dia` em `settings`.** Valor `{ dia: 'AAAA-MM-DD', plano: CustomPlan }` em forma canônica. Sem migration; uma linha; guardar de novo troca (idempotente); `dia` diferente de hoje = sem escolha. Valor ilegível no banco = sem escolha (D-118), sem erro. Perde o histórico das escolhas de dias passados. Risco baixo. Desfaz apagando a chave.
**2B — tabela nova `chosen_plans` (`day` PK, `plan_json`, timestamps).** Guarda uma escolha por dia, para sempre. Pede migration à mão com `down`, schema, teste de schema e doc. Risco médio. Só vale se o histórico for desejado (pergunta 1).
**2C — coluna `plans.custom_plan_json`.** `plans` é uma linha por estado (2.3): a escolha teria de ser copiada a cada resposta e procurada "a última de hoje"; mistura o que o aluno escolheu com o que o Gregor gerou. Risco médio.

**3A (recomendada) — a escolha do dia manda na sessão.** Com escolha guardada hoje, `getDaySession` usa ela (o `mode` da busca só escolhe o `recommended` mostrado); sem escolha, a sessão do `mode`. Escolha só com modo (ou `{}`) **não é escolha**: o PUT apaga a chave `plano_do_dia` e devolve a sessão do `mode` mandado (padrão `completa`), com o hash de hoje, sem plano; "Começar" sem mexer não grava plano novo (D-128) e o GET seguinte com outro `mode` não fica preso a ele (achado da revisão). Plano igual ao recomendado mandado com todos os valores cai em `sameAsRecommended` (`session.ts:695`): mesma sessão, outro hash e outro `planId` (aceito pela D-128). Com plano, o hash ganha a chave `plan` canônica; sem plano a chave não entra e os hashes já gravados não mudam. A sessão refeita (`plans.ts:90`) recebe o mesmo plano.
**3B — o `mode` da busca vence a escolha.** Recarregar com outro modo perderia a escolha.

**4A (recomendada) — `PUT /api/session/plan`.** PUT porque trocar é idempotente. Zod estrito no formato do `CustomPlan`: `mode` do enum; `minutes` número; `subjects` lista de `{ subjectId: string, minutes?: number }`; `methods` só as 4 chaves, números. Malformado = os códigos de 4.1 (403 outra origem, 415, 400 `json_invalido`, `campo_desconhecido` ou `entrada_invalida`), nada gravado; número infinito (`1e999` vira `Infinity` no `JSON.parse`) conta como malformado. Número negativo, fração, enorme e finito (99999), matéria inexistente ou arquivada: aceito e ajustado pelo Gregor, com motivo em `plan.reason` e `notices`. Resposta = o mesmo corpo do GET, com `recommended` do `mode` da escolha (padrão `completa`). Risco baixo.
**4B — POST.** Sugere criar algo novo a cada chamada; a troca no mesmo dia é o caso comum.

## 4. O que não fazer
- Pôr o nome da matéria no Gregor ou nos motivos: D-123 ("manter"), a tela junta pelo `subjectId`.
- Expor `plano_do_dia` no `PUT /api/settings`: escolha do dia não é configuração editável ali.
- Usar `DaySession.plan` no hash: muda com o `now` (D-128).
- Recusar plano estranho ou pedir confirmação: D-118.
- Rota de apagar a escolha: mandar só `{ mode }` (ou `{}`) já apaga a escolha (3A).
- Tela da janela: ATL-193.

## 5. Recomendado
1A, 2A, 3A e 4A: nenhuma mudança de schema, uma regra só para o dia (a do hash, D-099), e a tela recebe tudo numa chamada. Contrato comum às duas subtarefas e ao ATL-193:

```ts
getDaySession(db, now, mode) -> PlannedSession & { recommended: StudyPlan; chosen: CustomPlan | null; options: PlanOptions }
// options sai do mesmo snapshot (um estado só por pedido): matérias ativas com nome, mais as citadas em `chosen`
// (com nome e `archived: true`), totais de Completa e Curta, `max` e `methods`. Um `now` e um fuso por pedido.
saveChosenPlan(db, now, plan: CustomPlan) -> void   // canônico, troca no mesmo dia
GET /api/session?mode=… e PUT /api/session/plan -> sessão & { recommended, chosen, options }
```

Subtarefas, em ordem:
1. **ATL-217 [Dados] Guardar o plano escolhido do dia.** Chave `plano_do_dia` com Zod na leitura e na escrita, forma canônica (chaves em ordem fixa, matérias na ordem recebida), regra do dia (3.2), `getDaySession` usando a escolha (3A) e o hash com `plan` só quando há plano; `options` calculado no mesmo `state` (matérias ativas com nome e as de `chosen`, totais de Completa e Curta); um `now` e um fuso lidos uma vez por pedido; a leitura da escolha fora do `db.batch` do snapshot. Sem migration. `docs/04` ganha a chave; D-132 em `docs/06`. Sonnet. Depende de: nada.
2. **ATL-218 [Web] Rotas do plano recomendado e do plano escolhido.** GET com `recommended`, `chosen` e `options`; `PUT /api/session/plan` (4A) com `rota`/`conferir`/`lerCorpoJson`; testes da seção 6; `docs/01` (tabela de rotas); D-133 em `docs/06`. Sonnet. Depende de: ATL-217 (`saveChosenPlan` e o novo retorno de `getDaySession`).

Decidido pela esteira, revisar: tudo acima.
**Pergunta para o Márcio:** 1) quer guardar o histórico das escolhas de cada dia (2B), para comparar depois com o recomendado? Até a resposta vale 2A; trocar depois é uma tabela nova, sem perder nada além das escolhas já passadas.

## 6. Impacto em docs e testes
- `docs/04-dados.md` (tabela de chaves de `settings`, a frase "validadas pelo Zod na borda" de `:424`, que passa a dizer que `plano_do_dia` é validada em `packages/db`, e a frase do hash em `plans`): ATL-217. `docs/01-arquitetura.md:200` (rotas): ATL-218. `docs/06`: D-132 (guardar e o dia) e D-133 (contrato da API).
- Testes atuais: `plans.test.ts:28-32` passa a tirar `recommended`, `chosen` e `options` antes do `toEqual`; o de corrida (`:146-154`, conta 4 `db.batch`) não muda se a leitura da escolha ficar fora do lote. O resto passa igual. Novo teste com o **hash fixo** (valor escrito no teste) de um estado conhecido sem escolha, para provar que o hash de hoje não mudou.
- Novos no ATL-217 (`queries`): escolha de hoje lida; de ontem ignorada; valor ilegível ignorado; troca no mesmo dia deixa uma linha; forma canônica igual para chaves em outra ordem; escolha só com modo apaga a chave e dá o mesmo `planId` do GET do modo; com plano, hash diferente e sessão refeita igual; a escolha sobrevive a uma resposta gravada (planId novo, mesma escolha); `options` traz matéria arquivada citada em `chosen`.
- Novos no ATL-218 (rota): sem plano (`chosen: null`, sessão = recomendado, `options` com nomes e sem arquivadas); com plano (PUT e GET dão a mesma sessão e o mesmo `planId`; recarregar igual); plano inválido ajustado (minutos negativos, matéria arquivada: 200 com motivo e aviso); malformado (chave estranha 400 `campo_desconhecido`, texto no lugar de número e `mode: 'longa'` 400 `entrada_invalida`, JSON ruim 400 `json_invalido`, `1e999` 400, outra origem 403: nada gravado); `{}` seguido de GET `?mode=curta` dá a Curta; troca no mesmo dia (o segundo PUT vale); virada do dia com relógio falso (23h50 → 0h10 no fuso: recomendado, `chosen: null`); `mode` da busca diferente da escolha (a escolha vale).

## Revisão (2026-12-27)
Revisores: 2. Veredito: corrigir antes (sem bloqueio); correções aplicadas acima.
| Achado | Gravidade | O que foi feito |
|---|---|---|
| `plans.test.ts:28-32` quebra com os campos novos; teste de corrida conta `db.batch` | importante | §6: tirar os campos novos; leitura da escolha fora do lote |
| Códigos de erro errados (403 origem, 415, `json_invalido`, `campo_desconhecido`) | importante | 4.1, 4A e §6 corrigidos |
| `{ mode }` guardado prendia o modo do dia | importante | 3A: só modo ou `{}` apaga a escolha; teste `{}` → GET Curta |
| `options` pedia um segundo snapshot | importante | `options` sai do mesmo `state` em `getDaySession` (ATL-217) |
| Nenhum teste fixa o hash sem plano | importante | teste com hash fixo |
| Falta teste "a escolha sobrevive às respostas" | importante | teste no ATL-217 |
| `Infinity` dá 400 | menor | infinito é malformado; teste com 99999 finito |
| Fuso lido duas vezes no PUT | menor | um `now` e um fuso por pedido |
| Matéria arquivada em `chosen` sem nome em `options` | menor | `options` inclui as de `chosen`, marcadas |
| `docs/04:424` "Zod na borda" | menor | frase ajustada no ATL-217 |
| Caminho de `params.ts` | menor | corrigido |
| Plano igual ao recomendado ganha outro `planId` | menor | frase em 3A (aceito pela D-128) |
