---
name: atelie-plano
description: Escreve o plano de uma história do Ateliê em planos/ — problema, pesquisa com fonte, opções (1A, 1B), o que não fazer, recomendação e impacto em docs e testes. Use quando o pedido for "faz um plano", "planeja essa história", "como a gente faria isso", "quais as opções para", e a história tiver várias subtarefas. Não use para ajuste pequeno nem para uma subtarefa só (nesses casos, plano curto no chat), e não para montar plano de estudo (isso é do Gregor).
---

# Plano de história

O plano diz **o que** será feito e **por quê**. O **como** fica para os prompts
(skill `atelie-prompts`). Quem decide é o Márcio; o plano existe para ele
decidir sabendo o que ganha e o que perde em cada caminho.

## Quando

- **Sim:** história com várias subtarefas.
- **Não:** ajuste pequeno (segue direto) ou uma subtarefa só (plano curto no
  chat).
- **Antes:** se há tela nova ou mudança visual, o demo (`atelie-demo`) vem
  primeiro, e o plano parte da opção que o Márcio escolheu.

## Passos

1. **Leia** o ticket, os docs que ele indica, a tabela "Leia antes de mexer" do
   `CLAUDE.md` e as decisões ligadas ao tema em `docs/06-decisoes.md`.
2. **Pesquise antes de opinar.** Cada fato que sustenta uma opção leva fonte:
   - no repositório: `caminho/arquivo.ts:linha`;
   - fora dele (biblioteca, serviço, limite de plano): o endereço da documentação
     oficial, aberto agora, e não de memória;
   - medido: o comando rodado e o que ele respondeu.

   Sem fonte, vira pergunta em aberto, e a recomendação não se apoia nela.
3. **Discorde antes de escrever.** Se a pesquisa mostrar caminho melhor que o
   pedido, ou o pedido contrariar uma decisão, diga em 1 a 3 linhas e espere.
4. **Escreva** `planos/ATL-<história>-nome-curto.md` (formato abaixo).
5. **Revise** com a skill `atelie-revisao`, antes de pedir a aprovação.
6. **Mostre no chat**, em português simples: o problema, as decisões numeradas
   com a sua recomendação e o caminho do arquivo.
7. **Aprovado**, anote no plano a escolha e a data, e siga para `atelie-prompts`.

## Formato

```markdown
# ATL-<história> · Título

Estado: em revisão | aprovado em AAAA-MM-DD

## 1. Problema
Lista numerada, um assunto por item: como é hoje, o que falta, por que importa.
Termina em **Pronto quando:** …

## 2. O que foi verificado
Por item do problema, numerado (1.1, 1.2, 2.1), cada um com a fonte.
Perguntas em aberto no fim, se houver.

## 3. Opções
Opção 1 responde ao item 1, e assim por diante: 1A (recomendada), 1B.
Em cada letra: o que muda, o que não muda, risco (baixo, médio, alto, e por
quê) e como desfazer.

## 4. O que não fazer
Cada caminho descartado e o motivo, para ninguém propor de novo.

## 5. Recomendado
O que escolher e por quê, ligado às regras do projeto. Depois, as subtarefas em
ordem: título, o que faz e por quê, modelo sugerido e "depende de".

## 6. Impacto em docs e testes
Que docs mudam, que testes quebram, que testes faltam e em qual subtarefa.
Se nada muda, diga por quê.
```

## Regras

- **Repositório público:** nada de dado pessoal, segredo, endereço de ambiente
  ou conteúdo real de estudo. Nada copiado de material de terceiros.
- **Subtarefa do tamanho de um commit.** Se o título não cabe em uma linha,
  divida. Duas que mexem nos mesmos arquivos não rodam ao mesmo tempo.
- **Só dependência real** em "depende de": "vem antes" não é dependência.
- **Decisão nova** entra em `docs/06-decisoes.md` no commit que a implementa.
- O plano não traz código, a não ser a assinatura curta de um contrato que
  várias subtarefas usam.
