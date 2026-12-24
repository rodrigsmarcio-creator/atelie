---
name: atelie-revisao
description: Revisa um PLANO do Ateliê (arquivo em planos/) tentando derrubá-lo, com agentes conforme o tamanho e cada achado conferido. Use quando o pedido for "revisa o plano", "tenta derrubar esse plano", "o plano tem furo?", ou logo depois de escrever um plano. Não é a revisão espaçada de estudo (isso é do Gregor, skill atelie-gregor) nem revisão de código ou de PR.
---

# Revisão de plano

A revisão começa discordando: procura onde o plano quebra antes que alguém
escreva código. "Não achei nada grave" vale, desde que diga o que foi conferido.

## Quantos revisores

| Plano | Revisores |
|---|---|
| Mexe em banco ou Gregor, ou tem 4 subtarefas ou mais | 2 |
| 2 ou 3 subtarefas, ou mexe em mais de um pacote, ou muda algo que o Márcio vê na tela, ou mexe com login, serviço externo ou dependência nova | 1 |
| 1 subtarefa, só docs ou texto, ou um pacote só sem alterar regra nem dado | nenhum: confira você mesmo |

Todos em Sonnet (D-086). Vale a primeira linha que servir. Esta tabela é a
autorização para abrir os agentes; fora dela, não abra.

## As quatro frentes

1. **Docs e decisões:** contraria `docs/06-decisoes.md`, um doc ou uma skill?
2. **Fatos:** cada fonte diz mesmo o que o plano afirma? Abra o arquivo na
   linha, rode o comando de novo, abra o endereço que sustenta a escolha.
3. **Quebrar a recomendada:** o que falha com dois pedidos ao mesmo tempo, rede
   caindo no meio, deploy no meio? Perde ou vaza dado? Dá para desfazer?
4. **Subtarefas:** cada uma é um commit? As dependências são reais? Duas
   paralelas mexem no mesmo arquivo? Os testes listados pegariam as falhas?

Com 2 revisores, frentes 1 e 2 para um, 3 e 4 para o outro. Com 1, ou sozinho,
as quatro.

## Como pedir a um agente

Cada um começa do zero. Passe: o caminho do plano, os docs a ler, a frente dele,
que **só lê** (não edita, não cria, não move nada) e que cada achado vem com:

- onde (seção do plano e `arquivo:linha`);
- o que dá errado, com o caso concreto;
- gravidade: **bloqueia** (quebra, perde ou vaza dado), **importante** (falha
  real, mas não impede) ou **menor**;
- a menor correção que resolve.

## Conferir antes de mostrar

Achado de agente é pista, não prova. Abra o que ele citou e confira você mesmo.
Descarte o que não se sustenta, junte repetidos e não invente achado para
preencher. Só o conferido chega ao Márcio.

## Depois

- **Achado que bloqueia, sem certeza da correção:** pare e registre a dúvida no
  plano, com a sua recomendação. Não chame mais revisores. Em rodada
  automática, pule o ticket (`docs/11-esteira.md`).
- **Correção menor:** aplique no plano e liste o que mudou.
- **Mudança grande de escopo, só com o sim do Márcio:** criar ou tirar
  subtarefa, trocar a opção recomendada, passar a mexer em banco ou Gregor,
  adicionar dependência ou contrariar uma decisão.
- **Registre** no fim do próprio plano:

```markdown
## Revisão (AAAA-MM-DD)
Revisores: N. Veredito: pode seguir | corrigir antes | refazer.
| Achado | Gravidade | O que foi feito |
|---|---|---|
```

Se mudou o que os revisores viram (opção ou subtarefas), passe de novo pela
parte que mudou.
