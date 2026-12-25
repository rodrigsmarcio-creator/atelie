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

Depois vêm este resumo e as regras novas: revisores (D-086), rebase antes do PR
(D-087), XP (D-088) e rodada automática que não trava (D-089). A D-087 e a D-088
foram aprovadas pelo Claude Duet; a D-089 foi pedida pelo Márcio e escrita pelo Duet
e por esta sessão. Confira as três.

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

1. **XP (ATL-100): respondida pelo Claude Duet.** A tentativa errada que completa uma
   prova dá só os 40 XP da prova, sem os 10 do acerto (D-088).
2. **Quantos revisores usar: resolvida.** O Márcio aprovou 2, 1 ou nenhum, conforme o
   plano, todos com Sonnet (D-086). A ATL-32 ainda foi revisada por 4.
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

# Rodada 2 (2026-12-24)

Pedido do Márcio durante a rodada: **evitar telas; focar no motor (Gregor) e no
backend**. Por isso ATL-26, ATL-36 a 41, ATL-129 e ATL-140 **ficaram para o
Márcio** (são de tela).

## Tickets

| Ticket | O que entrou | Situação |
|---|---|---|
| ATL-33 | Revisão espaçada: o Gregor diz quando rever cada item (dia de São Paulo) e quando um Ofício "precisa revisar". Comando `pnpm memory:rebuild` refaz a memória | Pronto para revisar |
| ATL-34 | Sessão do dia: o Gregor monta o que estudar hoje, em 4 blocos, nos modos Completa e Curta, com o motivo de cada escolha | Pronto para revisar |
| ATL-139 | Fase Aprender: um Ofício nunca tentado, com texto de estudo, começa com até 10 minutos de leitura | Pronto para revisar |
| ATL-35 | Ofensiva (dias seguidos), XP e nível | Pronto para revisar |
| ATL-27 | Os "bastidores" do app (rotas da API): ler matérias e configurações, importar, montar a sessão do dia e gravar respostas | Pronto para revisar |
| ATL-151 | Os testes automáticos se recusam a rodar contra um banco na internet | Pronto para revisar |

## Commits

| Commit | O que é |
|---|---|
| `fd04a4c` | ATL-94: cálculo da revisão (e o plano da ATL-33) |
| `9fd0075` | ATL-95: comando `memory:rebuild` |
| `1b0b1ba` | ATL-94: correção do "precisa revisar" (e o plano da ATL-34) |
| `0024219` | ATL-96: ordem dos blocos e fila de revisão |
| `fd83036` | ATL-97: a sessão do dia |
| `175c8e9` | ATL-98: testes dos casos de borda |
| `1c5071e` | ATL-146: fase Aprender |
| `926a316` | ATL-147: testes dos casos de borda |
| `ec381cf` | ATL-99: ofensiva |
| `989ca22` | ATL-100: XP e nível |
| `ce4b9db` | ATL-83: rotas de leitura e configurações |
| `20949e0` | ATL-84: rota de importação |
| `fdc7719` | ATL-81: rota da sessão do dia |
| `879fa03`, `92757ea`, `4f7409b` | ATL-82: gravação das respostas |
| `fecf860`, `5c4c59b`, `4480d5b` | correções da validação (segurança e tamanhos) |
| `0fa2857` | ATL-151: testes recusam banco remoto |

## Decisões para o Márcio conferir

- **D-090:** o dia vira no horário de São Paulo (antes virava às 21h); revisão só
  aparece em Ofício que já tem prova.
- **D-091:** o `memory:rebuild` nunca tira prova; sem `--apply`, ele só lista as
  provas que faltam (mas refaz a memória mesmo assim).
- **D-092:** o que vence vale por dia, não por hora; se você acertou e depois
  errou no mesmo dia, o item volta; matéria arquivada não entra na sessão.
- **D-093:** quem está começando recebe um Ofício de cada matéria, dividindo o
  tempo (exceção à regra anterior, D-038).
- **D-094:** a leitura dura 10 minutos (no máximo metade do tempo do Ofício);
  quem só leu e não respondeu nada vê a leitura de novo. Os números são um chute
  inicial.
- **D-095 e D-096:** resposta com data no futuro (erro de relógio) não conta
  na ofensiva nem no XP; a tela mostra quanto falta para o próximo nível.
- **D-097 (mexe no seu uso):** até existir login, o app só abre no próprio
  computador; **o celular na rede de casa não acessa**. Para voltar atrás, tire
  `-H 127.0.0.1` de `apps/web/package.json` e libere o endereço em
  `ATELIE_HOSTS`. Na publicação (ATL-29) essa variável é obrigatória.
- **D-098:** um item já respondido não pode mudar de tipo ao reimportar; o texto
  dos materiais fica no banco.
- **D-099:** o plano de estudo vale para o dia inteiro.
- **D-100:** resposta por escrito sem nota da Jane não conta como certa nem como
  errada; aprovada, vale 40 XP.
- **D-101 e D-102:** quem corrige as alternativas é o servidor; reenviar não
  duplica; há limites de tamanho para os textos.

## A lembrar

- Importar as notas da Jane ainda não existe e não achei ticket para isso: falta
  criar. (Feito depois, no ATL-180, D-104.)
- Pequeno: um Ofício sem nenhum item (só se todos forem arquivados) ainda entra
  na sessão.
- Pequeno: no reforço, revisões atrasadas de um Ofício podem passar na frente do
  erro de outro. É como o plano pediu; dá para inverter se você preferir.
- O teste que faltava no ATL-139 (ler não dá XP nem ofensiva) foi feito no
  ATL-35.
- Pequeno: o texto de estudo dos dados de exemplo não existe, então a fase não
  aparece neles.
- Reimportar uma matéria trocando o tipo de um item muda o XP antigo (anotado no
  ATL-84).

## O que ficou de fora

| Ticket | Motivo |
|---|---|
| ATL-26, ATL-36 a 45, ATL-129, ATL-140 | São telas: você pediu para evitar |
| ATL-28 (login) | Precisa de tela e de conta Google |
| ATL-29 (publicar o app) | Precisa das suas contas |
| ATL-30 (backup) e ATL-141 | Dependem do app publicado |
| ATL-46 a 49 (Google Agenda) | Precisam de conta Google e de tela |
| ATL-124 (primeira matéria de verdade) | Precisa dos seus arquivos |
| ATL-20, 21 e 17 (fechamento) | Ficam para depois das telas e da publicação |

## Situação final

- Lint, build e 1.194 testes passaram (eram 786 no começo da rodada).
- **Não verificado:** testes no Docker, CI e SonarCloud (só rodam com PR). Os
  testes rodaram no Node 22; o projeto pede o 24.
- Tickets no Jira estão Em andamento, com comentário. Nenhum Concluído. Sem PR,
  sem merge, sem mexer na `main`.
- Próximo passo: revisar as decisões D-090 a D-102 (a D-097 é a que muda o seu
  uso) e criar o ticket de **importar as notas da Jane**, que ainda não existe:
  sem ele, a prova de Explicação não sai pelo app. (Feito depois, no ATL-180, D-104.)

# Rodada 3 (2026-12-24)

Pedido: revisar os 9 tickets das rodadas 1 e 2 e criar e fazer o ticket das notas da
Jane. Sem telas. A revisão parou no meio por limite de uso e foi retomada com **no
máximo 2 revisores por vez** (pedido do Márcio).

## Revisão: o que achou e corrigiu

Um revisor novo (Opus) por ticket, um commit por ticket. Nenhum erro na conta central do
motor (domínio, revisão, sessão, XP). Os problemas estavam nas bordas.

| Ticket | Erro corrigido | Testes que não pegavam erro, agora pegam |
|---|---|---|
| ATL-27 | Duas respostas quase juntas podiam completar uma prova sem gravá-la; a importação cortava o texto num caractere invisível; o mesmo arquivo enviado duas vezes dava erro | gravação da resposta, reenvio |
| ATL-151 | Um endereço de banco na internet escrito com `file:` na frente passava pela proteção | a proteção está ligada aos testes |
| ATL-139 | Texto de estudo só com espaços entrava e podia apagar o texto bom | os 5 campos de texto |
| ATL-25 | Alternativa marcada contava como texto escrito (sem efeito no XP) | fuso dos dados de exemplo |
| ATL-31 | A trava do motor deixava passar data sem fuso e import do app | a própria trava |
| ATL-32 | — (um texto de doc desatualizado) | 9 testes |
| ATL-33 | — | 5 testes |
| ATL-34 | — | 4 testes |
| ATL-35 | — (dois textos de doc desatualizados) | 4 testes |

Testes: de 1.194 para 1.259.

## Só anotado (decisão sua)

- **Ofício sem nenhum item** ainda entra na sessão. Hoje o app não cria um assim; resolver
  quando existir "arquivar item" (ATL-34).
- **Ordem do reforço:** revisão atrasada de um Ofício passa na frente do erro de outro. É o
  que o plano pediu (ATL-34).
- **"Precisa revisar" pode acender no meio do dia**, porque essa conta usa blocos de 24
  horas, e o resto usa o dia de calendário (ATL-33).
- **Repetir o mesmo exercício dá 10 XP a cada acerto**, sem limite por dia (ATL-35).
- **Pergunta aberta por mais de 24 horas** não é gravada (ATL-27).
- **Cartão de alternativas sem a tentativa gravada:** o ticket antigo pedia erro; não foi
  feito, porque uma linha ruim derrubaria o app, e a gravação já impede isso (ATL-25).
- **Rodar os testes de dentro da pasta de um pacote** não passa pela proteção de banco
  (ATL-151). Nenhum comando do projeto faz isso.
- Alguns testes menores que ainda deixam passar (listas por tipo de item, relatório dos
  revisores do ATL-27 e ATL-34).
- A **D-094** ainda diz "critério não atendido por completo"; já está atendido.

## Decisões a revisar desta rodada

- **D-103:** se duas respostas chegam juntas, a segunda é gravada com a hora logo depois da
  primeira; texto com caractere que o banco não guarda é recusado.
- **D-104 (notas da Jane):** comentário diferente numa nota já importada é ignorado sem
  aviso; se duas importações caem juntas, uma responde "tente de novo"; se o conteúdo for
  reimportado antes da avaliação, a nota vale para o texto novo.

## Ticket novo: ATL-180, importar as notas da Jane

Feito. A resposta por escrito agora pode virar a prova de Explicação:

1. `pnpm grades:export` cria, na pasta `imports/`, o arquivo com as respostas esperando nota.
2. A Jane (o Claude) lê, avalia e escreve o arquivo de notas.
3. `pnpm import:run <arquivo de notas>` grava a nota; se aprovar, a prova aparece (+40 XP).

Como passou pela esteira: plano em `planos/ATL-180-notas-da-jane.md`, 2 revisores (nada
bloqueou), ajudante Opus implementou e um outro validou do começo ao fim num banco de
teste. A validação achou 2 falhas pequenas, já corrigidas.

**Não existe ainda:** tela para importar e para ler o comentário da Jane.

## Situação final da rodada 3

- Lint, montagem e 1.293 testes passando (eram 1.194 no começo da rodada).
- **Não verificado:** os testes no Docker de verdade, o CI e o SonarCloud (só rodam com PR).
  Os testes rodaram no Node 22; o projeto pede o 24. Eu só simulei o Docker copiando os
  mesmos arquivos.
- Branch `teste-duet-gregor` no GitHub. Sem PR, sem merge, sem mexer na `main`. Nada
  marcado como Concluído no Jira.

## Escolhas respondidas pelo Márcio (depois do relatório), já aplicadas

- **D-105:** resposta depois de 24 horas é aceita e anotada como "24 horas ou mais".
- **D-106:** só o primeiro acerto de cada exercício no dia dá os 10 pontos. Os cartões
  seguem como antes (não entraram na pergunta).
- **D-107:** no reforço, todos os erros vêm antes das revisões atrasadas.
- **D-108:** o aviso "precisa revisar" conta por dia, não por hora.

Elas substituem as anotações acima sobre 24 horas, pontos repetidos, ordem do reforço e
"precisa revisar".
