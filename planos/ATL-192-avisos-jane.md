# ATL-192 · Avisos do que pedir à Jane

Estado: aprovado em 2026-12-27 pelo Claude Duet, aprovador da rodada (D-089), com as correções da revisão

## 1. Problema
1. Pela D-109 a Jane só gera conteúdo ou corrige quando o Márcio pede pelo Duet. Hoje nada no
   app diz que é hora de pedir: o Ofício fica aguardando (D-119) e a Explicação espera a nota
   sem aviso. É isso que faz a Jane "demorar" ou "nunca corrigir".
2. A sessão do Claude Code no PC não tem um comando que mostre o que gerar; só o
   `grades:export`, que cobre as Explicações e não os Ofícios sem problemas ou exercícios.
3. O docs/09 e a skill `atelie-conteudo` não descrevem o pedido pelo Duet nem como completar
   um Ofício que já existe.

**Pronto quando:** `GET /api/jane-requests` devolve os avisos com o texto para colar no Duet;
`pnpm jane:pending` mostra e grava no PC o que falta; docs/09 e a skill descrevem o fluxo;
testes da rota nos quatro casos do ticket.

## 2. O que foi verificado
1.1 `DaySession.waiting` traz só os Ofícios com todas as dimensões paradas, com `causes`
`nota_da_jane`, `sem_problemas` ou `sem_exercicios` (`packages/core/src/types.ts:218`,
`packages/core/src/planner/waiting.ts:77`).
1.2 A lista vem de todos os candidatos à matéria nova; só o plano escolhido a filtra
(`session.ts:236-249`, `inScope`). O teto do modo não muda a lista: `planSession(state,
'completa')` dá a lista inteira, sem gravar plano.
1.3 `getStateSnapshot` já é exportado (`packages/db/src/queries/snapshot.ts:84`; o fuso por `getTimezone`, `settings.ts:35`); `getDaySession`
grava em `plans` (`plans.ts:68`), por isso a rota nova não o chama.
1.4 Explicações contam pelo critério do `grades:export` (D-119): `pendingExplanations(db)`
(`packages/db/src/export-grades.ts:18`), sem nota e sem solução vista.
1.5 `SkillState.name` existe para os motivos (`types.ts`, interface `SkillState`).
1.6 Modelo de rota: `apps/web/app/api/progress/route.ts` (`rota`, `conferirBusca`,
`abrirBanco`); toda rota só atende o host local (D-097). Teste: `openings/route.test.ts`.
2.1 `grades:export` grava `imports/explicacoes-pendentes-<dia>.json`, só lê o banco
(`export-grades.ts:57-90`).
2.2 Um arquivo pode trazer só itens novos de Ofício existente: `skills` não tem mínimo
(`packages/db/src/import/schema.ts:319`) e o limite de 3 a 60 conta arquivo + banco
(`check.ts:246`, `itemsAfterImport`). `subject` é obrigatório (`schema.ts:318`).
3.1 docs/09 tem "Fluxo com o Claude Code" (`docs/09-schema-importacao.md:834`) sem o Duet;
a skill fala do `grades:export` (`.claude/skills/atelie-conteudo/SKILL.md:223`).
3.2 Rotas listadas em `docs/01-arquitetura.md:199`; comandos no `CLAUDE.md`, "Comandos".

Em aberto: o ATL-191 (outro plano em curso) mexe em `plans.ts` e na rota da sessão; este plano
só lê `getStateSnapshot` e não muda nenhum dos dois.

## 3. Opções
**1. De onde vêm os avisos de conteúdo**
- 1A (recomendada): só os Ofícios aguardando (`waiting`), como pede o ticket. Muda: nada no
  Gregor. Risco baixo. Desfazer: trocar a fonte numa função.
- 1B: todo Ofício com uma dimensão parada (`stalledDimensions`), mesmo ainda no bloco 2. Avisa
  antes, mas pede à Jane quando ainda há o que estudar: mais pedidos, mais ruído.

**2. Fluência sem exercícios (`sem_exercicios`, D-121)**
- 2A (recomendada, tomada pela esteira, revisar): também vira aviso. A D-121 já diz
  "peça à Jane"; ficar de fora deixaria Ofício aguardando sem aviso. Risco baixo.
- 2B: só problemas e Explicações, ao pé da letra do ticket.

**3. Forma dos avisos**
- 3A (recomendada, tomada pela esteira, revisar): um aviso por Ofício **e por causa** (problemas ou
  Fluência; um Ofício com as duas dá dois) e um só para as Explicações ("3 Explicações esperando avaliação"). Explicações
  primeiro (corrigir é rápido e destrava logo), depois os Ofícios na ordem de `waiting`.
  O texto para colar leva nomes, não IDs, e manda rodar `pnpm jane:pending`; a sessão do PC
  junta até 3 Ofícios **da mesma matéria** por arquivo, um arquivo por matéria (D-131; o arquivo tem um `subject` só, `schema.ts:318`, e o validador não confere a matéria do Ofício, `validate.ts:249`). Sem paginação: a lista cabe em 2 × candidatos + 1. A lista não é filtrada pelo plano escolhido do dia (ATL-191): falta conteúdo de qualquer jeito.
- 3B: um aviso único de conteúdo para todos os Ofícios. Esconde qual Ofício está parado,
  que é o que o Painel (ATL-194) quer mostrar.

Contrato comum (ATL-219 e ATL-220):
`getJaneRequests(db: Db, now: string): Promise<JaneRequest[]>`, com
`JaneRequest = { kind: 'explicacoes' | 'problemas' | 'fluencia'; skillId: string | null;
skillName: string | null; subjectName: string | null; count: number | null; text: string; prompt: string }`
(`text` para o Painel, `prompt` para colar no Duet). A rota responde `{ requests }`.

**4. Comando no PC**
- 4A (recomendada, tomada pela esteira, revisar): `pnpm jane:pending`, novo, mostra no
  terminal os avisos (a mesma `getJaneRequests`) e grava `imports/pendencias-jane-<dia>.json`
  (`type: "conteudo_pendente"`) com, por Ofício: matéria (campos que o arquivo precisa
  repetir), Ofício, causa, motivo do Gregor o que falta por categoria (do motivo do `problemRound`), os enunciados que ele já tem naquela dimensão,
  para a Jane não repetir, e quantos itens o Ofício já tem e o teto de 60 (`check.ts:246`). Para as Explicações, chama a mesma gravação do `grades:export`
  (extraída numa função, sem mudar o comando). Um comando só para a sessão do PC.
  Abre o banco como o `grades:export` (`tsx --env-file-if-exists=.env`, `openFromEnv`): sem `DATABASE_URL`, sai com código 1 e "Defina DATABASE_URL". Arquivo do mesmo dia: mesmo comportamento do `grades:export` (`export-grades.ts:74-77`). O tipo `conteudo_pendente` entra na dica de "não é arquivo de importação" do `import:validate` (`schema.ts:406-412`) e no `imports/README.md`. Risco baixo: só lê o banco. Desfazer: tirar o script.
- 4B: ampliar o `grades:export` para tudo. Muda o comando que a D-059 definiu só para as notas.
- 4C: só documentar os dois passos, sem comando novo. A sessão do PC não teria a lista de
  Ofícios parados.

**5. Docs e skill**
- 5A (recomendada): seção "Pedido pelo Duet" no docs/09, **ao lado** do "Fluxo com o Claude
  Code" (que segue sendo o fluxo de matéria nova, com a amostra de 20%), com o arquivo só de itens novos (2.2), e o mesmo resumo na skill `atelie-conteudo`.
  Diz que, com o banco no PC (antes do banco na nuvem, D-036), a sessão confere a branch da pasta (o comando
  existir) e o `DATABASE_URL` local do `.env`, e para se faltar.

## 4. O que não fazer
- Pôr os avisos dentro do `GET /api/session`: arquivo do ATL-191 e mistura o plano com pedidos.
- Chamar `getDaySession` na rota: gravaria plano a cada leitura do Painel.
- Chamar a API do Claude ou escrever no banco fora da importação (D-109, D-004).
- Mudar o Gregor ou criar coluna/estado novo: `waiting` já basta (D-119).
- Contar as Explicações pela lista `waiting` (contraria a D-119).
- IDs no texto para colar: ficariam velhos; o comando dá os IDs na hora.

## 5. Recomendado
1A, 2A, 3A, 4A, 5A: reaproveitam o que o Gregor e o `grades:export` já calculam, não mexem em
schema nem no Gregor e deixam uma fonte só para a rota e o comando. Decisões novas no
`docs/06-decisoes.md` com "**Decidida pela esteira, revisar.**": uma para os avisos (no ATL-219)
e uma para o comando (no ATL-220), com o próximo número livre na hora do commit (o ATL-191 pode
pegar a D-132 antes).

Subtarefas, em ordem:
1. **ATL-219 [Web] Rota de avisos do que pedir à Jane.** `getJaneRequests` em
   `packages/db/src/queries/jane-requests.ts` e `GET /api/jane-requests`. Fonte única dos
   avisos. Sonnet. Depende de: nada.
2. **ATL-220 [Dados] Comando de pendências para a Jane.** `pnpm jane:pending` e a função de
   gravação extraída do `grades:export`. Sonnet. Depende de: ATL-219 (`getJaneRequests`).
3. **ATL-221 [Docs] Fluxo do pedido pelo Duet.** docs/09, skill `atelie-conteudo`,
   `docs/01-arquitetura.md` (rota) e `CLAUDE.md` (comando). Sonnet. Depende de: ATL-220 (nome do
   comando e do arquivo).

Revisores pela D-086: **2**, com a validação independente no fim: a skill `atelie-dados` conta consulta nova como mexer no banco.

## 6. Impacto em docs e testes
- Docs: docs/09 e skill (ATL-221); `docs/01-arquitetura.md`, `CLAUDE.md` (ATL-221);
  `docs/06-decisoes.md` (ATL-219 e ATL-220).
- Testes novos, ATL-219: `jane-requests.test.ts` (texto e ordem) e `route.test.ts` da rota:
  sem pendência, só problemas, só Explicações, os dois, e Fluência (2A); Ofício com duas causas (dois avisos); a rota não grava plano (`plans` com 0 linhas depois do GET); Ofício de matéria arquivada não gera aviso, mas a Explicação dela conta (critério do `grades:export`, D-119, escrito no docs/09); host e busca vazia como nas outras rotas.
- Testes novos, ATL-220: comando como `export-grades.test.ts` (banco em memória, pasta
  temporária): sem pendência não cria arquivo; com Ofício parado grava o arquivo;
  `grades:export` continua igual; sem `DATABASE_URL` sai com código 1; arquivo do mesmo dia; `import:validate` do arquivo dá a dica.
- Nada quebra: o Gregor, o schema e as rotas existentes não mudam.

**Limite aceito (tomado pela esteira, revisar):** Ofício a que falta Compreensão conceitual ou Autonomia sem nenhum item ativo nunca entra em `waiting` (D-119: dimensão sem item não para) e não gera aviso. Fica anotado na decisão nova e no ATL-224, que investiga o "nunca corrige".
A skill passa a exigir `dimension` e `category` nos problemas (sem eles o problema não conta, `round.ts:73-85`).

## Revisão (2026-12-27)
Revisores: 2. Veredito: corrigir antes (sem bloqueio); correções aplicadas acima.
| Achado | Gravidade | O que foi feito |
|---|---|---|
| Revisores: consulta nova conta como banco | importante | 2 revisores e validação final |
| Ofício com duas causas perdia uma | importante | um aviso por Ofício e por causa; teste |
| Faltavam testes "não grava plano" e matéria arquivada | importante | testes no ATL-219; docs/09 explica a contagem |
| Plano escolhido do ATL-191 filtra `waiting` | importante | avisos não filtram; escrito em 3A |
| Arquivo junta Ofícios de matérias diferentes | importante | até 3 da mesma matéria; `subjectName` no aviso |
| Dimensão sem item nunca avisa | importante | limite aceito, anotado |
| Problema sem `dimension`/`category` não conta | menor | por categoria no arquivo; skill exige os campos |
| `getStateSnapshot` em `snapshot.ts:84` | menor | corrigido |
| Comando sem `.env`; arquivo do mesmo dia; dica do `import:validate`; README | menor | 4A e testes |
| Teto de 60 itens | menor | o arquivo leva itens e teto |
| docs/09 substituía o fluxo de matéria nova | menor | seção ao lado |
| Motivo da 4B; ATL-141 sem doc | menor | corrigidos |
