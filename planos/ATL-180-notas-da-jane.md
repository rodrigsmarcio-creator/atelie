# ATL-180 · Importar as notas da Jane para a Explicação

Plano da rodada 3 (automática, D-089). **Decidida pela esteira, revisar.**

## Problema

A resposta por escrito (Explicação) é gravada, mas fica "aguardando avaliação" para
sempre: não há como exportá-la para a Jane nem trazer a nota de volta. A prova
Explicação não sai pelo app (D-102). O formato já está decidido em
`docs/09-schema-importacao.md`, "Notas da Jane" (D-059). Falta o código.

## Como fazer

1. **`pnpm grades:export`** (novo, em `packages/db`): tentativas de item
   `dimension = 'explicacao'` sem linha em `explanation_grades` e sem solução vista,
   em ordem de data e ID. Grava `imports/explicacoes-pendentes-<dia>.json` (dia no fuso
   de `settings`); arquivo do mesmo dia é reescrito. Sem pendentes, avisa e não cria.
2. **Conferência** (`validateImportFile`): recusa 2 (`id` ou `review_log_id` repetido no
   arquivo; o schema ainda não confere), 3, 5 e 6 contra o banco.
3. **Importação** (`runImport`, ramo `notas_explicacao`): num lote só, com guarda contra
   mudança entre a leitura e a gravação (responde conflito): linha em `imports`
   (`kind = 'notas_explicacao'`, `grades_inserted`, `skipped`), linhas em
   `explanation_grades` (`graded_at` = `generated_at`) e a prova `explicacao`.
4. **Prova:** pela mesma conta do `memory:rebuild` (`derive-memory.ts`), com
   `earned_at` = hora da importação. Só a prova `explicacao` de tentativa avaliada
   neste arquivo; o que faltava de antes continua com o `memory:rebuild` (D-091).
   Prova já existente não muda. Nada em `review_logs` nem em `memory_states`.
5. **Saídas:** o comando `import:run` e a rota `/api/import` mostram notas novas,
   puladas e provas conquistadas.

## Contraponto

- **Risco:** se a Jane reimportar o conteúdo e mudar a rubrica entre a resposta e a
  avaliação, a nota vale para a rubrica nova. Aceito: o export leva a rubrica do momento.
- **Risco:** nota é para sempre (sem UPDATE). Nota errada só se corrige com outra
  tentativa. É a regra do `docs/04`; `import:validate` antes reduz o engano.
- **Fora:** tela Importar, e mostrar o comentário da Jane ao Márcio (não há rota
  nem ticket para isso).

## Como testar

Responder uma Explicação, exportar, escrever a nota, importar: a prova aparece (nota que
aprova) ou não (reprova). Repetir o mesmo arquivo não muda nada. Arquivo recusado não
grava nada.

## Revisão (D-086, 2 revisores em Sonnet)

Nada bloqueia. Ajustes que valem sobre o texto acima:

1. **Conferência:** a recusa 2 já existe (`checkGradesFile`, `check.ts`). Não duplicar; o
   `runImport` de notas usa a mesma `validateImportFile` do `import:validate`.
2. **Conta da prova:** `deriveMemory` com todas as tentativas do Ofício, as notas já gravadas
   mais as novas com `importedAt` = o mesmo valor gravado em `imports.ran_at`, as
   `provenKinds` de `proofs` e o fuso de `settings`. Sai só a prova `explicacao` de nota
   **inserida agora** (as puladas não contam). Se uma nota antiga já cumpria o critério sem
   prova gravada, fica para o `memory:rebuild`.
3. **Lote:** `imports` antes das notas (chave estrangeira); `skill_id` vem da tentativa; com
   todas as notas puladas, não inserir lista vazia.
4. **Guarda:** contagem de `explanation_grades` e `updated_at` dos Ofícios avaliados (uma
   reimportação muda quais provas se aplicam). Não contar `review_logs`. Conflito só se
   algo disso mudou; senão o erro sobe.
5. **Saída:** `RunSummary` vira união por `type`; a resposta `notas_explicacao` traz
   `importId`, notas novas e puladas e as provas conquistadas. Atualizar os testes que hoje
   esperam recusa, `docs/01`, `docs/06` e o "limite conhecido" da D-102.
6. **Testes a mais:** depois de importar, `memory:rebuild` sem `--apply` não lista prova nova
   e `memory_states` fica igual; o XP sobe 40, também com duas notas aprovadas no mesmo
   Ofício; dependente desbloqueia; Explicação "não se aplica" grava a nota sem prova.
7. **Só anotado:** reimportar conteúdo pode mudar `prompt`, `followup` ou `answer` de item já
   respondido antes da avaliação (D-098 permite). O export leva o texto atual.
