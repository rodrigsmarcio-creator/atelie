# ATL-225 · Correções da revisão do PR 57

Estado: aprovado em 2026-12-27 pelo Claude Duet, aprovador da rodada (D-089), com as correções da seção "Revisão", que valem sobre o texto acima onde divergirem.

## 1. Problema
1. O aviso do que pedir à Jane só sai com o Ofício já aguardando; o aluno passa dias no bloco 2
   com uma dimensão parada sem saber que precisa pedir (`jane-requests.ts:121`).
2. Dimensão que falta sem nenhum item ativo (Compreensão conceitual, Autonomia, Explicação) nunca
   para nem avisa (limite da D-134): o Ofício fica sem como ser dominado, em silêncio.
3. Um `prompt` por aviso (`jane-requests.ts:99`); a D-131 junta até 3 Ofícios por arquivo, e o
   Márcio cola vários textos no Duet.
4. Motivos do plano personalizado dizem `matéria de "<Ofício>"` ou `matéria <ULID>`
   (`custom-plan.ts:67-69`, usados em :180 e :444-446): a tela não consegue pôr o nome.
5. "Começar" sem mexer apaga a escolha: `{ mode }` não é escolha e apaga a chave
   (`chosen-plan.ts:108-110`). Janela reaberta já preenchida perde o plano do aluno.
6. Regra repetida: (a) a conta do que falta é refeita no db (`jane-requests.ts:79-83`) quando
   `stalledDimensions` (`waiting.ts:55-86`) já a faz; (b) o dia do usuário em três lugares:
   `userDay` (`export-grades.ts:17`), `dayOf` (`chosen-plan.ts:82`), `calendarDays` (`calendar.ts:10`).
7. `JaneRequest` com campos nulos conforme o `kind` (`jane-requests.ts:50-58`), daí
   `isSkillRequest`, `?? ''` e `skill_name` possivelmente `undefined` (`jane-pending.ts:65`).

**Pronto quando:** os 7 pontos corrigidos, `planSession` igual (mesmos testes do Gregor sem
mudança de expectativa), hash fixo de `plans.test.ts` igual, docs e D-136 a D-139 gravados.

## 2. O que foi verificado
- Candidatos do bloco 2: `newMaterialCandidates(state)` (`order.ts:51`), já sem matéria arquivada;
  `checkWaiting` só marca aguardando com todas as que faltam paradas (`waiting.ts:102`).
- `stalledDimensions` é usado também por `study-list.ts:158`: campo novo nele não muda a lista.
- Autonomia vem de qualquer acerto válido em exercício que não seja Explicação (docs/03, seção 5, lista do bloco 2);
  `MemoryItem.dimension` cobre `conceitual`, `fluencia`, `problemas`, `explicacao` (`types.ts:53`).
- O hash usa `dayOf` em `AAAA-MM-DD` (`plans.ts:40`); `en-CA` com ano, mês e dia de 2 dígitos dá
  o mesmo texto, conferido pelo teste do hash fixo (`plans.test.ts:59`).
- `PlanSubject` já leva `subjectId` à parte (`types.ts:239`); `DaySession.notices` é `string[]`
  (`types.ts:266`) e a tela do ATL-193 ainda não existe: mudar o tipo não quebra tela.
- `CHOSEN_PLAN_KEY` sai pelo index (`db/src/index.ts:12`) e ninguém de fora usa.

## 3. Opções e decisões
**1 e 2 — D-136 (muda a D-134), tomada pela esteira, revisar.** 1A (recomendada): o core ganha
`contentNeeds(state) -> ContentNeed[]`, um por candidato com algo a pedir:
`{ skillId, waiting: boolean, needs: { dimension, cause, lacking: number | null, reason }[] }`,
com `cause` = `sem_exercicios | sem_problemas | sem_itens` (`nota_da_jane` fica no aviso das
Explicações). `sem_itens`: dimensão que falta com 0 itens ativos dela (Autonomia: 0 exercícios
fora da Explicação). Ordem: os aguardando na ordem de `waiting`, depois os outros na ordem do
bloco 2. **Não muda:** `checkWaiting`, a D-119, `WaitCause`, `planSession`. **Risco:** baixo, mais
avisos (o ruído que a D-134 temia); o `waiting` marca o urgente. 1B: avisar só no db com
`stalledDimensions`: repete a ordem e a regra no db (ponto 6a).

**6a.** `stalledDimensions` passa a devolver `lacking` (quantos faltam de Fluência; `null` nos
outros) e o db usa o `reason` do core no `text`; some `lackingOf`. **Risco:** baixo; muda o texto
do Painel (docs acompanham).

**6b.** `dayKey(at, timezone): string` (`AAAA-MM-DD`) em `calendar.ts`, exportado; `calendarDays`
passa a usá-lo; `userDay`, `dayOf` e o hash usam ele. **Não muda:** o hash dos planos sem escolha.
**Risco:** baixo, preso pelo teste do hash fixo (ganha comentário de quando atualizar).

**3 e 7 — D-137 (muda a D-134), tomada pela esteira, revisar.** A rota responde
`{ requests, prompt }`: `prompt` único com todos os pedidos e os passos do PC uma vez (`null` sem
pedido), para o "copiar tudo"; o `jane:pending` imprime o mesmo. `JaneRequest` vira união por
`kind`: `explicacoes` com `count: number`, sem campos de Ofício; `problemas`, `fluencia` e
`sem_itens` com `skillId`, `skillName`, `subjectName` string, `dimension` e `waiting`.
**Não muda:** o `prompt` de cada aviso, a ordem. **Risco:** baixo, JSON muda (ninguém consome
ainda além do comando); docs/01 e docs/09 acompanham.

**4 — D-138 (refina a D-128; a D-123 continua).** 4A (recomendada): `notices` vira
`{ subjectId: ULID | null; text: string }[]`; as linhas de matéria escolhida (repetida, não existe,
arquivada, 0 min, sem Ofício hoje) vão como aviso com `subjectId` e texto sem rótulo
("arquivada, sai do plano"); em `plan.reason` ficam com o ULID, para o registro. Some
`subjectLabel`. **Não muda:** o nome não entra no Gregor; o motivo do bloco 2 do recomendado
(docs/03, seção 4). **Risco:** baixo. 4B: lista `plan.dropped` à parte (dois lugares para avisos).

**5 — D-139 (muda a D-132 e a D-133), tomada pela esteira, revisar.** 5A (recomendada): PUT sem
escolha (`{ mode }` ou `{}`) não toca na chave e só devolve o corpo do GET com o `recommended` do
modo; a escolha só some com `DELETE /api/session/plan` (idempotente, mesma conferência de origem,
devolve o corpo do GET), o botão "Usar o recomendado" do ATL-193. **Por quê (D-118):** o aluno
nunca perde o plano sem pedir, e a segurança fica no backend, não numa tela que precisa lembrar de
não chamar o PUT; amanhã a escolha vence sozinha. **Risco:** baixo; sem o botão, voltar ao
recomendado no mesmo dia pede o DELETE. 5B `{ reset: true }`: mexe no schema estrito que também
valida a chave gravada. 5C só documentar: depende da tela acertar.

## 4. O que não fazer
- Mudar quando o Ofício sai do bloco 2 ou fazer `sem_itens` aguardar (D-119 fica).
- Pôr o nome da matéria no Gregor (D-123) ou mudar o hash dos planos sem escolha (D-132).
- Paginar os avisos: continuam cabendo em poucos por candidato.

## 5. Recomendado
1A, 6a, 6b, D-137, 4A e 5A. Subtarefas (S1 e S2 mexem em `index.ts` e `types.ts` do core: não
rodam ao mesmo tempo):

1. **[Gregor] O que pedir à Jane sai do core** (Opus). `contentNeeds`, `lacking` em
   `stalledDimensions`, `sem_itens`; docs/03 seção 5, contrato na skill atelie-gregor, D-136.
   Depende de: nada. Testes: Ofício no bloco 2 com Fluência parada (`waiting: false`); `sem_itens`
   nas três dimensões; aguardando como hoje; ordem; `expectDeterministic`; testes da sessão sem
   mudança de expectativa.
2. **[Gregor] Dia do usuário e avisos por matéria** (Opus). `dayKey` no core e nos três lugares;
   `notices` com `subjectId`; D-138. Depende de: nada. Testes: `dayKey` na virada (02:30 UTC = dia
   anterior em São Paulo); hash fixo igual, com o comentário; `custom-plan.test` com `subjectId` e
   sem "matéria de".
3. **[Dados] Avisos da Jane na forma nova** (Sonnet). `getJaneRequests` sobre `contentNeeds`, união
   por `kind`, `{ requests, prompt }` na rota e no comando; arquivo de pendências com os do bloco 2
   e `sem_itens`; um helper só para o aviso de arquivo vencido e `exportPendingContent` à parte;
   tira `activeFluencyItems` do index se ninguém mais usa; docs/01, docs/09, D-137. Depende de: 1.
   Testes: `jane-requests.test`, `route.test` (`prompt` `null` sem pedido), `jane-pending.test`.
4. **[Web] Começar não apaga a escolha** (Sonnet). PUT sem escolha não grava; `DELETE
   /api/session/plan`; `deleteSetting` em `settings.ts`; `CHOSEN_PLAN_KEY` fora do index;
   docs/01, docs/04, D-139. Depende de: nada. Testes: `{ mode }` mantém a escolha; DELETE apaga,
   repetido dá 200, de outra origem 403.

**Revisores (D-086):** 2 (mexe no Gregor), em Sonnet, mais 1 agente na validação independente.

## 6. Impacto em docs e testes
- docs/03 (seção 5, tipos de `notices`), skill atelie-gregor (contrato), docs/01 (rotas
  jane-requests, PUT e DELETE do plano), docs/04 (`plano_do_dia`: só o DELETE apaga), docs/09
  ("Quando pedir"), docs/06 (D-136 a D-139, cada uma no commit da sua subtarefa).
- Quebram e são ajustados: `jane-requests.test`, `route.test` dos avisos, `jane-pending.test`,
  `custom-plan.test` (texto), testes do PUT que esperam apagar com `{ mode }`.
- Avisar no ATL-193 (tela): "Começar" pode mandar o PUT sempre; "Usar o recomendado" chama o DELETE;
  avisos por matéria pegam o nome em `options` pelo `subjectId`.

## Revisão (2026-12-27)
Revisores: 2. Veredito: corrigir antes (sem bloqueio). **As correções abaixo valem sobre o texto acima.**
| Achado | Gravidade | O que foi decidido |
|---|---|---|
| `sem_itens` dentro de `stalledDimensions` faria o Ofício aguardar (fere D-119) | importante | `sem_itens` só existe em `contentNeeds`, nunca em `stalledDimensions`, `checkWaiting` nem `WaitCause`. Teste: Ofício a que só falta Compreensão conceitual com 0 itens segue com `waiting === null` e a mesma sessão |
| Só matéria arquivada escolhida cai no recomendado e perde o aviso | importante | `customSession` repassa os avisos de matéria do `normalizePlan` também quando cai no recomendado; teste |
| PUT só com modo, com escolha gravada, ignorava a troca de modo | importante | PUT só com `mode` (ou `{}`), havendo escolha gravada, troca só o `mode` dela (`{}` não muda nada); sem escolha gravada, nada é gravado e vale a sessão do modo; testes |
| D-137 também muda a D-135 (arquivo de pendências) | importante | D-137 diz "muda a D-134 e a D-135"; docs/09 acompanha |
| Nada limita a 3 Ofícios por arquivo (D-131) | importante | arquivo de pendências e `prompt` único divididos em grupos de até 3 Ofícios da mesma matéria (um pedido por grupo) |
| Linhas de arredondamento/corte do motivo da matéria e matéria inexistente | importante | 4A cobre também `clean(entry.minutes, label)` (custom-plan.ts:191); texto sem rótulo; o `subjectId` fica no aviso e a tela usa um nome genérico ("matéria não encontrada") quando não está em `options` (anotar no ATL-193) |
| S3 e S4 mexem em arquivos de S2 | importante | ordem fixa e sequencial: S1 → S2 → S3 → S4; nada em paralelo |
| Sobreposição de causas, cartão, volume de avisos | menor | a causa específica (`sem_exercicios`, `sem_problemas`, `nota_da_jane`) vence `sem_itens`, sem duplicar; cartão não conta como exercício para a Autonomia; **um `JaneRequest` por Ofício** listando as necessidades (`needs: { dimension, cause, lacking, reason }[]`), em vez de um por causa. Testes: dimensão em `notApplicable` não gera aviso; Ofício só com cartões gera `sem_itens` de Autonomia |
| `dayKey` criaria um `Intl.DateTimeFormat` por chamada | menor | `dayKeyOf(timezone)` devolve a função, com o formatador criado uma vez |
| DELETE sem `mode` | menor | `DELETE /api/session/plan?mode=` devolve o corpo do GET daquele modo |
| `plan.reason` "para o registro" | menor | frase tirada: `plans` não grava o motivo |
| "Pronto quando" contraditório; `notices: string[]` em route.test.ts:23; docs/01:202 e D-128 | menor | "testes da sessão recomendada sem mudança de expectativa"; os três acompanham |
| ATL-224 e marcas de refinamento | menor | D-132, D-133, D-134 e D-135 ganham "refinada pela D-13x"; o caso "dimensão sem item" sai do ATL-224 (resolvido aqui) |
| `ItemDimension` em types.ts:52; Autonomia sem dimensão | menor | corrigido; `existing` de `sem_itens` de Autonomia sai vazio |
| S2 junta 6b e D-138 | menor | S2 vira dois commits: S2a (dia do usuário) e S2b (avisos por matéria) |
