# 11 · Esteira de desenvolvimento

Como o trabalho anda, do ticket ao merge. A esteira é seguida de forma **rígida,
sempre**. A única exceção é o primeiro commit (ATL-59), feito direto na `main`,
sem PR, porque o repositório ainda não existe e não há CI. O push dele só sai
com ordem do Márcio.
Base: o processo do projeto Zappi (referência de processo, não de produto).

Ordem do projeto: alinhar ideias → montar a esteira → criar o roadmap no Jira
→ desenvolver ticket a ticket. Estado em `docs/08-roadmap.md`, épico 0.

## Jira

- Chave `ATL`. Hierarquia: **Épico → História → Subtarefa**.
- Toda história tem **critérios de aceite**, a lista de **docs a ler** e o
  **modelo sugerido** (`CLAUDE.md`).
- Subtarefas com prefixo: `[Dados]`, `[Gregor]`, `[Web]`, `[Infra]`,
  `[Testes]`.
- Fluxo contínuo, sem sprints. Status: **A fazer → Em andamento → Em análise →
  Concluído**.
- O Claude move os status pelo conector da Atlassian (o Márcio autoriza o
  conector). Concluído **só depois do merge confirmado**.
- O plano dos épicos e histórias é aprovado pelo Márcio **antes** de criar
  qualquer ticket.
- Quando uma decisão nova ou uma correção mudar um ticket, atualizar no mesmo
  momento o **pai, as subtarefas e os tickets que dependem dele**. A descrição da
  subtarefa é o prompt que a sessão executa.
- Ao fim de cada história, apresentar ao Márcio as decisões marcadas "revisar",
  em linguagem simples.
- **Ao iniciar um ticket**, o Claude, antes de qualquer outra coisa: (1) põe o
  Márcio como **responsável** do ticket; (2) move o ticket para **Em andamento**;
  (3) move para **Em andamento** também a **história** e o **épico** acima dele,
  se ainda estiverem em A fazer. Exemplo: ao começar uma subtarefa do épico
  Ficha, a subtarefa, a história dela e o épico Ficha ficam Em andamento, e a
  subtarefa fica com o Márcio. Épico e história concluídos só depois que todos
  os filhos estiverem Concluídos.

## Git

- Repositório **público** no GitHub (D-034). Por ser público, ficam fora do Git:
  banco, PDFs, segredos e conteúdo real (`.gitignore`).
- **Uma branch por subtarefa:** `ATL-<n>-descricao-curta`.
- **Commit** em português, começando por `ATL-<n>`, **com corpo** que explica o
  porquê (o que mudou está no diff). No merge (squash), o corpo vai junto para a
  `main`: passe o título e o texto ao comando de merge.
- Dentro de um **plano aprovado** (arquivo em `planos/`, ou o plano curto no chat
  para a subtarefa), o Claude faz o commit sem perguntar (D-078).
- **Antes de abrir o PR**, rebase da branch na `main` atual, para o CI testar o
  código como ele vai ficar. Se a branch já estava no GitHub, o push precisa de
  `--force-with-lease`: só na branch da própria subtarefa, nunca na `main`. O
  merge continua squash (D-087).
- **PR** com título `ATL-<n> Título`. Nunca commitar direto na `main`.
- **Uma sessão por ticket.** A sessão abre com o ticket, os critérios de aceite
  e os docs a ler.
- O Claude **nunca** faz push sem o Márcio mandar. O merge e o Concluído são do
  Claude, nas condições abaixo (D-075).

## Método: demo, plano, revisão e prompts

Para história com **várias subtarefas** (D-078). Ajuste pequeno segue direto; uma
subtarefa só tem plano curto no chat.

| Passo | Skill | Sai |
|---|---|---|
| 1. Demo, só em tela nova ou mudança visual (D-077) | `atelie-demo` | `prototipo/<tema>/` |
| 2. Plano | `atelie-plano` | `planos/ATL-<história>-nome-curto.md` |
| 3. Revisão do plano | `atelie-revisao` | seção "Revisão" no próprio plano |
| 4. Aprovação do Márcio | | plano marcado como aprovado |
| 5. Prompts | `atelie-prompts` | uma subtarefa do Jira por prompt |

- **`planos/`** fica no Git, sem dado pessoal (o repositório é público). O plano
  aprovado sobe no PR da primeira subtarefa.
- **Revisores:** 2 em banco, Gregor ou plano grande, 1 em plano médio, nenhum em
  pequeno, todos em Sonnet (D-086; a tabela está na skill). Login, serviço externo
  ou dependência nova pede pelo menos 1. Mudança grande de escopo só com o sim do
  Márcio.
- **Cada prompt** é uma subtarefa, com sessão, branch, commit e PR próprios. O
  texto fica na descrição da subtarefa.
- **Plano grande** (4 subtarefas ou mais, ou banco ou Gregor) termina com uma
  validação independente, antes de concluir a história.

## Rodada automática

Só quando o Márcio pede uma rodada em que a sessão trabalha sozinha, numa fila de
tickets e numa branch só (D-089). Fora dela, vale o resto deste documento.

- **Não para para perguntar.** Diante de uma dúvida, segue a própria recomendação
  e registra "tomada pela esteira, revisar" no plano, no resumo da rodada e, se
  afetar produto ou arquitetura, em `docs/06-decisoes.md`.
- **Pula o ticket**, anota o motivo no resumo e vai para o próximo quando:
  - um revisor aponta algo que bloqueia e a correção não é certa;
  - um teste continua falhando depois de 2 tentativas;
  - seguir contrariaria uma decisão que o Márcio já tomou.
- **Ticket pulado** não deixa código na branch: o que não teve commit sai, e o que
  já teve é desfeito com `git revert`. Ticket que depende dele também é pulado.
- **Para de vez** só no limite de tickets da rodada, sem ticket que dê para fazer,
  ou se algo puder quebrar a `main` ou dados reais.
- **Não ganha permissão nova:** push só na branch da rodada; sem PR, merge ou
  Concluído, a não ser que o Márcio peça.

## Pull request e checks

- Checks obrigatórios: **CI** e **Testes** (D-032, D-034). O SonarCloud roda no
  PR, mas ainda não é check obrigatório. O autor não aprova o próprio PR no
  GitHub, então a regra é "checks obrigatórios", não "aprovação obrigatória".
- O Claude explica o PR em português simples (o que mudou, por que, como
  testar).
- **O Claude faz o merge** (squash), sem perguntar, quando `CI`, `Testes` e
  SonarCloud estão verdes no último commit do PR (D-075). Check vermelho,
  pendente ou ausente, ou conflito: não faz. Se o Márcio pedir para ver o PR
  antes, espera.
- Com o merge confirmado, o Claude marca o ticket como **Concluído** e atualiza o
  checklist. História e épico, só quando todos os filhos estiverem Concluídos.

## Proteção da `main`

Ruleset **`main protegida`** no GitHub (*Settings → Rules → Rulesets*), criado
no ATL-64 e ativo na branch padrão (D-034):

- Só entra por PR; push direto na `main` é recusado.
- Checks obrigatórios: `CI` e `Testes` (nomes dos **jobs** do `ci.yml`; renomear
  um job sem atualizar o ruleset trava todos os PRs).
- Sem exigir aprovação e sem exigir a branch atualizada com a `main`.
- Sem force-push e sem apagar a `main`.
- **Sem exceção**: nem o administrador fura. Em emergência (por exemplo, o
  GitHub Actions fora do ar), o Márcio desliga o ruleset em *Settings → Rules*,
  resolve e liga de novo, registrando o motivo no ticket.

Para conferir o estado atual:

```
gh api repos/rodrigsmarcio-creator/atelie/rulesets
```

Para recriar (por exemplo, se o repositório for copiado):

```
gh api -X POST repos/rodrigsmarcio-creator/atelie/rulesets --input - <<'JSON'
{
  "name": "main protegida",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ { "context": "CI" }, { "context": "Testes" } ] } },
    { "type": "non_fast_forward" },
    { "type": "deletion" }
  ]
}
JSON
```

## CI (GitHub Actions)

Copiado do Zappi e adaptado depois:

- Roda em PR e em push na `main`.
- Ações fixadas por SHA; instalação com `--ignore-scripts`;
  `permissions: contents: read`; cancela rodadas antigas do mesmo PR.
- Jobs: lint, testes (Vitest, em Docker), build. Os checks se chamam **`CI`**
  (lint e build) e **`Testes`** (Docker); a proteção da `main` exige esses
  nomes (D-032).
- Cobertura mínima **por pasta** via Vitest: alta em `packages/core`, baixa ou
  nenhuma nas telas.
- Inclui o teste de contraste das três paletas (`docs/05-atelie.md`).

## SonarCloud

- Começa como no Zappi (análise automática, fora do repositório) e depois migra
  para análise pelo CI com cobertura. Antes da migração, desligar a análise
  automática.
- O repositório é público (D-034), então o plano gratuito não tem o limite de
  linhas que vale para repositório privado (confirmar as condições ao criar a
  conta).
- **`prototipo/` fica fora da duplicação** (ATL-155). Os protótipos HTML/JS são só
  referência e repetem estrutura entre si (10,2% de duplicação no PR 25, limite
  de 3%). Com a análise automática, o arquivo `sonar-project.properties` não vale:
  a exclusão está no SonarCloud (*Administration → Analysis Scope → Duplication
  Exclusions*, valor `prototipo/**`). Bugs e vulnerabilidades da pasta continuam
  sendo checados. Se `prototipo/` virar código de verdade, tirar a exclusão. Ao
  migrar para a análise pelo CI, levar a regra para `sonar.cpd.exclusions`.

## Docker

Só nos **testes do PR**. No dia a dia, `pnpm dev`. Deploy gratuito no MVP (D-035); o deploy automático é o ATL-29.

O job `Testes` constrói o `Dockerfile.test` (Node 24 fixado por tag e digest,
pnpm pelo `corepack`, usuário `node`) e roda `pnpm test` dentro dele. O
`coverage/lcov.info` sai do container com `docker cp` e sobe como artefato
`coverage-lcov` (o Vitest só gera o arquivo se os testes passam; ele sobe mesmo
quando o job falha só pelo limite de cobertura). Para rodar igual na máquina (com o
Docker aberto), na raiz do repositório:

```
docker build -f Dockerfile.test -t atelie-test .
docker run --name atelie-test atelie-test
docker cp atelie-test:/app/coverage/lcov.info coverage/lcov.info
docker rm atelie-test
```

O dia a dia segue `pnpm test`. Para atualizar a imagem base, troque a tag e o
digest juntos no `Dockerfile.test`.

## Registro de mudanças

Mudanças de produto ou arquitetura entram em `docs/06-decisoes.md` no mesmo
commit. O histórico de código é o Git; não criar `_old`, `_v2` ou `.bak`.

## Referências do Zappi

Arquivos de onde copiar (ficam fora do repositório): o `ci.yml` do GitHub
Actions, a seção de regras de Jira e Git do `context.md` e a lista de
ferramentas do PDF `ferramentas-zappi`. Não copiar um `context.md` gigante lido
inteiro a cada sessão: aqui o contexto é `CLAUDE.md` + os docs que o ticket
indica.
