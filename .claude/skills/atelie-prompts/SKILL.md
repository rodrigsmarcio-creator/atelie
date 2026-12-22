---
name: atelie-prompts
description: Corta um plano aprovado do Ateliê em subtarefas do Jira, cada uma com um prompt que outra sessão executa sozinha, um commit por subtarefa. Use quando o pedido for "gera os prompts", "quebra o plano em tarefas", "cria as subtarefas do plano", "prepara as próximas sessões", e depois de o Márcio aprovar um plano de planos/. Não use sem plano aprovado.
---

# Prompts do plano

Cada prompt é a **descrição de uma subtarefa do Jira**. Outra sessão, sem esta
conversa, executa só com ele, o `CLAUDE.md` e os docs indicados. Não há cópia do
prompt no repositório.

## Passos

1. **Confira** que o plano está aprovado e que o código ainda é o que ele
   descreve. Se mudou, diga antes.
2. **Mostre a lista** (título, modelo, depende de) e espere o sim: nada é criado
   no Jira sem aprovação (`docs/11-esteira.md`).
3. **Crie as subtarefas** na história, na ordem das dependências, com o prefixo
   de área (`[Dados]`, `[Gregor]`, `[Web]`, `[Infra]`, `[Testes]`).
4. **Guarde o plano no Git:** crie a branch da primeira subtarefa e commite nela
   o arquivo de `planos/`. Ele sobe no PR dela.
5. **Diga qual abrir primeiro**, o modelo, e quais podem rodar juntas.

## O prompt

```markdown
## Contexto
O que se quer e por quê, em poucas linhas. Plano: `planos/<arquivo>.md`.
**Fora do escopo:** o que um executor puxaria por engano.

## Critérios de aceite
Itens que dá para conferir com sim ou não.

## Docs a ler
Só os que a tarefa pede, e os arquivos que vão mudar. Ler antes de escrever.

## O que fazer
Passos em ordem de dependência: arquivo, comportamento esperado e o padrão já
existente a seguir.

## Regras
As armadilhas desta tarefa, específicas e verificáveis.

## Conferência
Comandos (`pnpm lint`, `pnpm test`), o resultado esperado e o que olhar na mão.

## Docs e testes
O que atualizar e que casos testar, inclusive os de erro e de limite.

## Modelo sugerido
```

## Regras

- **Um prompt, uma subtarefa, uma sessão, uma branch, um commit, um PR.**
- **Completo sem a conversa:** nada de "como vimos" ou "a opção escolhida" sem
  dizer qual é.
- **Código no prompt** só com o rótulo "exemplo" ou "exatamente assim".
- Aponte para `docs/12-boas-praticas.md` e as skills da área; não copie as
  regras.
- Comentário no código e doc descrevem como é hoje: sem citar plano, ticket ou
  "antes era assim".

## Fim do plano: validação independente

Plano com **4 subtarefas ou mais**, ou que mexa em **banco ou Gregor**, é
**grande**. Depois do último merge, um agente que não escreveu o código (Opus em
banco ou Gregor, Sonnet no resto) confere, sem editar nada:

- os "Pronto quando" do plano, um a um, rodando o que der;
- o que as subtarefas deixaram entre si: regra repetida, contrato que não bate,
  doc atrasado, teste faltando.

Confira cada achado antes de mostrar. Correção vira subtarefa nova, com o sim do
Márcio. A história só é concluída depois disso. Plano menor dispensa o agente.
