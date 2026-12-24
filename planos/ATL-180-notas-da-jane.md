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
