# ATL-185 · Tempo da matéria nova dividido pelo peso das matérias (D-112)

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**, salvo a
pergunta da seção 5.

## 1. Problema
1. O bloco 2 é tudo ou nada: só o primeiro Ofício da ordem pode entrar parcial; os outros só
   entram inteiros, e a ordem põe o próximo Ofício da matéria mais pesada antes do primeiro
   da mais leve. Um Ofício de 30 min no bloco de 50 deixa a outra matéria de fora.
2. Não há fatia mínima nem rodízio: no usuário novo o tempo é repartido por igual, e com mais
   matérias que minutos cada uma recebe 1 min.
3. Falta dizer o que acontece com a fatia de uma matéria sem Ofício para hoje, e se a fatia
   que sobra recebe um segundo Ofício da mesma matéria.
4. O teste das 6 semanas usa Ofícios de 25 min e só a Completa, e não reproduz o problema.
5. O ATL-190 (plano personalizado) vai repartir minutos entre matérias escolhidas: a regra
   precisa ser uma função que ele reaproveite.

**Pronto quando:** os minutos do bloco 2 são repartidos pelo peso das matérias com Ofício para
hoje, cada uma com o Ofício dela (parcial se preciso), fatia mínima em `params.ts`, rodízio
determinístico, minutos inteiros, teto respeitado, `reason` em cada fatia, Completa e Curta;
o teste de 6 semanas não deixa matéria 2 dias seguidos sem matéria nova; `docs/03` (seções 4
e 5) e `docs/06` atualizados; `pnpm test` verde.

## 2. O que foi verificado
- 1.1 Só entra parcial quem está em `opening`: o primeiro da ordem, ou um de cada matéria no
  usuário novo (`packages/core/src/planner/session.ts:142-147`); os demais só se
  `estimatedMinutes` cabe na sobra (`session.ts:152-159`). Regra da D-038.
- 1.2 Ordem do bloco 2: em andamento, peso, `unlocks`, `depth` (`order.ts:87-92`); a ordem é
  global, não por matéria.
- 1.3 **Medido** (teste temporário, apagado): cenário da simulação
  (`session-simulation.test.ts:21-77`) com `estimatedMinutes: 30` e 5 Completas + 2 Curtas por
  semana. Depois do dia 0, o bloco 2 tem um Ofício só por dia; Redes, aberta, fica fora nos
  dias 1-8 e 17-34 (18 dias seguidos), e Cálculo nos dias 9-16.
- 2.1 `shareMinutes` reparte por igual e dá a sobra de quem precisa de menos aos outros
  (`session.ts:58-71`); o teste espera 13 e 12 na Curta (`session.test.ts:151-161`) e 25
  matérias com 1 min (`session.test.ts:163-171`).
- 2.2 Peso é inteiro 0-100 e o padrão da importação é 0 (`packages/db/src/schema/subjects.ts:17`,
  `import/run.ts:121`); `SubjectState` não tem nome (`types.ts:83-88`, `queries/snapshot.ts:88`).
- 2.3 `LEARN_MINUTES = 10`, `ITEM_MINUTES.explicacao = 10` (`params.ts:100`, `:110-116`); a
  D-122 deixa a fatia mínima para esta história (limite sobre o Ofício de 10 min).
- 3.1 Aguardando sai antes da ordem e o próximo entra (`session.ts:127-141`, D-119); todos
  aguardando: bloco pulado, tempo não vai a outro bloco (`docs/03-gregor.md`, seção 5).
- 4.1 `sixWeeks` e `followTheApp` usam 25 min e só `'completa'` (`session-simulation.test.ts:66`,
  `:129-134`, `:244-256`); `followTheApp` fixa dia 35 e ofensiva 35 (`:311-331`).
- 5.1 `studyList(skill, state, minutes, rng?)` já recebe os minutos sem a leitura (D-122,
  `session.ts:167`): a divisão só decide a fatia de cada Ofício.

## 3. Opções
**1A (recomendada) Fatia por peso entre as matérias do dia.** Entram as matérias ativas com
Ofício para hoje (candidato não aguardando). Fatia = teto × peso ÷ soma dos pesos delas, em
minutos inteiros pelo acumulado arredondado para cima (D-093), na ordem peso maior, depois
`id`. Soma 0 (todas com peso 0): partes iguais. 60/40: 30/20 na Completa, 15/10 na Curta.
Muda a D-093 (usuário novo deixa de ser por igual). Risco baixo; desfazer = reverter o commit.
**1B** Alternar a matéria por dia: descartada pelo Márcio (D-112).

**2A (recomendada) Fatia mínima `SUBJECT_MIN_MINUTES = 10` como piso de quem entra.** Cabem
`floor(teto ÷ 10)` matérias (5 na Completa, 2 na Curta). Se todas cabem, todas entram, e quem
fica abaixo de 10 sobe para 10, pago pelas outras pelo peso. Por que 10: é o que mantém 60/40
inteiro na Curta (25 × 0,4 = 10) e é a leitura e a Explicação. Custo: matéria leve ganha mais
que o peso (70/30 na Curta: 15/10). Risco baixo. **2B** Abaixo de 10 sempre vai ao rodízio,
mesmo com vaga (texto do ticket): pesa menos, mas a matéria leve anda dia sim, dia não. Ver 5.

**3A (recomendada) Rodízio só quando há mais matérias que vagas.** Fixas = as de fatia ≥ 10
(no máximo vagas − 1); as outras dividem as vagas livres em turnos: começa em
(dias de estudo antes de hoje × vagas livres) mod tamanho do rodízio, na ordem peso, `id`.
Dia de estudo = dia de calendário do fuso com alguma tentativa. Não muda no meio do dia
(D-099) e dia sem estudo não gasta a vez. Motivo no bloco, com o primeiro Ofício da matéria:
"Protocolos fica para o próximo dia de estudo, em rodízio: pelo peso 5 seriam 3 min, abaixo de
10". **3B** Rodízio pelo dia do calendário: quem estuda dia sim, dia não sempre perde a mesma
matéria. **3C** Pela última tentativa da matéria: os blocos 1, 3 e 4 também gravam tentativa.

**4A (recomendada) Ofícios dentro da fatia.** O primeiro Ofício de cada matéria, na ordem da
seção 4, recebe `min(fatia, estimatedMinutes)` e pode ser parcial (vale para todos, como a
D-093 fazia só no usuário novo; refina a D-038). Quem precisa de menos cede a sobra às outras
matérias do dia pelo peso (como `shareMinutes`). O que ainda sobrar vai a Ofícios **inteiros**
que caibam, na ordem global (mesma matéria ou outra, até a do rodízio): a regra de hoje. Segundo
Ofício nunca parcial. **4B** Sobra fica na matéria: a outra continua parcial e o bloco termina
antes.

**5A (recomendada) Matéria sem Ofício para hoje** (tudo aguardando, Dominado ou bloqueado) não
entra na conta; a fatia dela vai às outras matérias do bloco 2 (D-118, como a D-119 já põe o
próximo Ofício no lugar). Não contraria a regra de não passar tempo entre blocos: fica no
bloco 2. Com aguardando, o bloco ganha "Redes: nenhum Ofício para hoje (1 aguardando); o tempo
foi para as outras matérias", com o nome do Ofício aguardando no lugar de "Redes" (ver 6A).
Todos aguardando: bloco pulado, como hoje. **5B** Deixar a fatia vazia: tempo parado sem motivo.

**6A (recomendada) Motivo sem nome da matéria.** No primeiro Ofício de cada matéria: "20 min
pelo peso 40 da matéria", "+5 min que sobraram de outra matéria", "10 min, a fatia mínima
(pelo peso seriam 7)", "vez da matéria no rodízio"; nos inteiros da sobra: "entra no tempo que
sobrou no bloco". O `breakdown` ganha `fatia` e `rodizio`. Sem mudar o contrato. **6B**
`SubjectState.name`: muda o snapshot, o fixture e o teste de forma dele (`fixture.test.ts:89`);
fica para quando a tela pedir.

**7A (recomendada) Contrato reaproveitável** em `planner/split.ts` (o `shareMinutes` sai):
```ts
splitByWeight(subjects: { subjectId: ULID; weight: number }[], minutes: number, studyDays: number)
  -> { slices: { subjectId; minutes; reason: string[] }[]; resting: ULID[] }
fillSlices(slices, ordered: RankedSkill[]) -> { entry: RankedSkill; minutes: number; reason: string[] }[]
```
`planNewMaterial` chama os dois; o ATL-190 passa as matérias e os minutos escolhidos, ou as
fatias prontas a `fillSlices`.

## 4. O que não fazer
- Alternar matéria por dia (D-112). Rodízio pelo calendário (3B) ou pela última tentativa (3C).
- Guardar estado do rodízio no banco: o Gregor não guarda estado; a contagem de dias basta.
- Passar a fatia sem uso a outro bloco (D-119). Segundo Ofício parcial (espalha o estudo).
- Somar a fatia mínima ao teto, ou deixar a soma passar dele.

## 5. Recomendado
1A, 2A, 3A, 4A, 5A, 6A e 7A, numa linha nova D-123 em `docs/06-decisoes.md` (refina D-038 e
D-093, completa D-112). Subtarefas, nesta ordem:
1. **ATL-203 [Gregor] Divisão do bloco 2 pelo peso e rodízio.** `split.ts`, `SUBJECT_MIN_MINUTES`
   em `params.ts`, `planNewMaterial` usando os dois, testes unitários do `split.ts` e os testes
   que mudam. Opus. Depende de: nada (ATL-181 e ATL-184 já entraram).
2. **ATL-204 [Testes] Seis semanas sem matéria parada.** Cenário com 30 min e 5 Completas + 2
   Curtas. Sonnet. Depende de: ATL-203.

## 6. Impacto em docs e testes
- `docs/03-gregor.md`: seção 4 (dentro da fatia, a ordem é a da matéria); seção 5 (divisão,
  piso, rodízio, sobra, casos de borda do usuário novo: 60/40 com dois Ofícios de 30 dá 30/20
  na Completa e 15/10 na Curta); seção 10 (`SUBJECT_MIN_MINUTES`). `docs/06`: D-123. ATL-203.
- Quebram no ATL-203: `session.test.ts:151-161` (13/12 vira 15/10) e `:163-171` (25 matérias
  com 1 min viram 2 matérias, 13 e 12). Os números de `followTheApp` (dia 35, ofensiva 35) e
  de `sixWeeks` podem mudar porque Redes passa a entrar com Cálculo: medir de novo e atualizar
  com o motivo no commit, sem forçar.
- Faltam no ATL-203 (`split.test.ts`): 60/40 em 50 e 25; três matérias 50/30/20 (arredondamento,
  soma igual ao teto); piso; peso 0 e soma 0; rodízio em 3 dias de estudo seguidos e com um dia
  sem estudo no meio; matéria sem Ofício cede a fatia; sobra para Ofício inteiro; determinismo.
- Faltam no ATL-204: em 6 semanas, matéria com Ofício para hoje nunca fica 2 dias seguidos fora
  do bloco 2; minutos inteiros e soma ≤ teto todo dia; Completa e Curta. `startState` ganha os
  minutos do Ofício como parâmetro (25 continua o padrão dos cenários de hoje).

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: corrigir antes; as correções abaixo são certas e valem acima do texto das seções 1 a 7.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| A 2A (piso de 10 todo dia quando há vaga) muda o critério do ticket (rodízio para quem fica abaixo do mínimo) | importante | Mantida a 2A pela D-118 e pelo objetivo da D-112 ("mais de uma matéria anda"). A D-123 diz que muda o critério do ticket. Vai como pergunta ao Márcio no resumo da rodada (2A ou 2B), valendo a 2A; a troca fica só em `splitByWeight` |
| Piso numa passada só deixa outra matéria abaixo de 10 (ex.: 30/30/20/10/10) | importante | Conta repetida: quem fica no piso é preso em 10 e o resto é redividido pelo peso (acumulado arredondado para cima) até ninguém ficar abaixo. Teste em `split.test.ts` com esse caso e soma igual ao teto |
| Minutos no dia de rodízio ambíguos | importante | As matérias que entram hoje (fixas mais as da vez) passam juntas pela regra da divisão com piso. Teste com Curta 50/30/20 e os números esperados |
| O rodízio muda no meio do dia (D-099) quando um Ofício passa a aguardar, a nota chega, um Ofício vira Dominado ou entra conteúdo | importante | O rodízio conta todas as matérias ativas com algum Ofício não Dominado e desbloqueado, inclusive as aguardando; quando a vez cai numa sem Ofício para hoje, passa para a próxima. A matéria que já tem tentativa hoje no Ofício do bloco 2 continua no plano refeito. Teste: plano refeito no meio do dia depois de mudar quem está no rodízio |
| Com mais matérias que vagas, uma matéria fica mais de 1 dia fora, por construção | importante | Limite escrito na D-123 e no docs/03: no máximo `ceil(tamanho do rodízio ÷ vagas livres) − 1` dias de estudo seguidos fora. O critério do ATL-204 passa a ser esse limite (com 2 matérias, 60/40, nunca fica fora). Cenário extra com 4 matérias na Curta |
| Peso 0 (padrão da importação) tira a vez de matéria com peso | importante | Com algum peso acima de 0, matéria de peso 0 não é fixa nem disputa o rodízio com as de peso: entra só na sobra (Ofício inteiro) ou no fim do rodízio. Todas com peso 0: partes iguais. Registrado na D-123 e na pergunta ao Márcio |
| A justificativa "10 = leitura e Explicação" não fecha (leitura fica em 5 numa fatia de 10) | importante | Justificativa corrigida (10 é o que mantém 60/40 inteiro na Curta). Limite na D-123 e no docs/03. No ATL-204, conferir que a matéria presa no piso por semanas ainda chega à prova da Explicação |
| Motivo, nome da matéria e Ofício para hoje | importante | O motivo fica sem o nome da matéria (o Gregor não recebe o nome; mudar snapshot fica para a tela), escrito como desvio do ticket na D-123. "Fica para o próximo dia" só quando a matéria não entrou nem pela sobra |
| Sobra cedida às outras sem conta inteira | menor | Mesmo acumulado arredondado para cima; teste com 3 matérias, piso e sobra, soma ≤ teto |
| Contrato para o ATL-190 | importante | `splitByWeight` ganha uma opção que desliga o rodízio (todas as matérias passadas entram), para o plano personalizado nunca deixar de fora uma matéria escolhida; quem fica em descanso no recomendado aparece com 0 min e motivo |
| `isNewUser` em `order.ts` e `primeiroDaMateria` podem ficar sem uso | menor | Se ficarem sem uso com `fillSlices`, saem junto com o teste deles, e o commit diz isso |
| Parâmetro sem origem; linhas erradas | menor | `SUBJECT_MIN_MINUTES = 10` com `HIPÓTESE (D-123)`, sem C-xx, e na seção 10 do doc; linhas corrigidas na implementação |
