# Teste de esteira automática: Gregor, rodada de 2026-12-24

Branch: `teste-duet-gregor`. Nada foi para a `main`, nenhum PR foi aberto e nenhum
ticket foi marcado como Concluído.

## O que o Ateliê ganhou

O Gregor já sabe responder, para cada Ofício:

- quanto foi provado, e quanto dá para confiar nisso;
- se está bloqueado, disponível, em prática, liberado ou dominado, e por quê;
- quando cada uma das 5 provas foi conquistada, e em qual tentativa.

Nada disso aparece na tela ainda. São as regras; as telas vêm em outros tickets.

## Tickets

| Ticket | O que entrou | Situação |
|---|---|---|
| ATL-31 | Trava automática: o Gregor não pode usar relógio, sorteio nem fuso da máquina | Pronto para revisar |
| ATL-25 | Um cenário de exemplo, tirado do banco de teste, para testar o Gregor (ATL-77) | Pronto para revisar |
| ATL-32 | Domínio, desbloqueio, estados e as 5 provas (ATL-91, ATL-92 e ATL-93) | Pronto para revisar |

Os planos da ATL-31 e da ATL-25 já existiam, aprovados pelo Márcio. O da ATL-32 é
novo e **o Márcio ainda não leu**: foi aprovado pela regra desta rodada, porque os
4 revisores não acharam nada que impedisse.

## Decisões para o Márcio conferir

Estão em `docs/06-decisoes.md`, da D-082 à D-085. As que mais mudam o uso:

1. **A última tentativa pode ser um erro e mesmo assim completar a prova.** Exemplo:
   4 problemas certos e o quinto errado. A prova é do conjunto.
2. **Ver a solução de um problema invalida a rodada inteira** de 5.
3. **Pré-requisito novo bloqueia** até um Ofício já provado. As provas ficam
   guardadas e voltam a valer quando o pré-requisito for cumprido.
4. **O mínimo de dimensões é 2, e não 3**, como o texto antigo dizia.

## Commits

| Commit | O que é |
|---|---|
| `0ada62a` | ATL-90: a trava de pureza |
| `8740641` | ATL-77: o cenário de exemplo |
| `75930e0` | ATL-90: brechas da trava achadas na validação |
| `cb519a0` | ATL-91: domínio e confiança (e o plano da ATL-32) |
| `0a25015` | ATL-92: desbloqueio e estados |
| `d5a6dc4` | ATL-93: as 5 provas |
| `f2edca0` | ATL-32: ajustes da validação |

O último commit da branch é este resumo.

## Testes

- Lint, build e testes passaram antes de cada commit. Eram 639 testes; agora são 786.
- As provas calculadas pelas regras saem iguais às do cenário de exemplo, que foram
  escritas à mão.
- Quebrei 31 regras de propósito, uma de cada vez: os testes perceberam 30. Reforcei
  o teste que falhou, e ele agora percebe a que faltava.
- A validação independente da ATL-32 comparou 30 mil históricos sorteados com uma
  segunda versão das regras, sem nenhuma diferença. As três histórias foram
  validadas, e o que apareceu foi corrigido, menos o ponto da matéria arquivada
  (abaixo).
- **Não rodei:** os testes no Docker, o CI e o SonarCloud. Eles só rodam no GitHub.

## Dúvidas abertas

1. **XP (ATL-100):** a tentativa errada que completa uma prova ganha os 40 XP?
   Recomendo dar só os 40 da prova, sem os 10 do acerto.
2. **Quantos revisores usar:** o método pede 4 nos planos do Gregor. O Márcio pediu 2,
   com Sonnet, para o resto da rodada, mas o pedido chegou depois da última revisão.
   Outra sessão propôs uma regra fixa: nenhum revisor em plano de 1 subtarefa, só de
   texto ou que não muda regra nem dado; 1 em plano com 2 ou 3 subtarefas, mais de um
   pacote ou mudança de tela; 2 em banco, Gregor ou 4 subtarefas ou mais, com 1
   validação no fim. **Não gravei isso no método**: falta o Márcio confirmar.
   Recomendo aceitar. O risco é deixar passar mais erro no Gregor.
3. **Recalcular provas (ATL-95):** recomendo que o recálculo só acrescente provas,
   nunca tire.
4. **Matéria arquivada (ATL-81 e ATL-97):** o Gregor ainda não sabe que uma matéria
   está arquivada. Hoje nada arquiva matéria, então não atrapalha.

## O que ficou de fora

- ATL-33, ATL-34, ATL-139 e ATL-35: o limite da rodada era 3 tickets.
- Gravar as provas no banco (ATL-95) e mostrar tudo isso na tela.
- A skill `atelie-motor`, instalada na conta, é uma versão antiga (fala em "Curador" e
  em uma prova por tentativa). Segui a `atelie-gregor`, que está no repositório.
  Recomendo remover a antiga da conta, para não confundir outras sessões.

## Próximo passo

Revisar a branch, começando pelas decisões da D-082 à D-085 e pelo plano da ATL-32.
Para continuar com a ATL-33, o modelo indicado é o Opus, porque é regra do Gregor.
