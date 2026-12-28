# 01 · Arquitetura

Como o Ateliê é construído: linguagens, pacotes, fronteiras e ordem de
construção. Toda escolha aqui tem uma linha correspondente em
`docs/06-decisoes.md`.

## Visão geral

```
┌─────────────────────────────────────────────────────────────┐
│  apps/web  (Next.js + React + Tailwind)                      │
│  telas · route handlers (/api) · importação · Google Agenda  │
└──────────────┬──────────────────────────────┬───────────────┘
               │ chama                        │ chama
┌──────────────▼───────────┐     ┌────────────▼───────────────┐
│  packages/core (Gregor)  │     │  packages/db (Drizzle)     │
│  puro · sem I/O          │     │  libSQL · migrations · seed │
│  domínio · sessão · FSRS │◄────┤  monta o estado e entrega  │
│  ofensiva · XP           │     │  ao core; grava o resultado │
└──────────────────────────┘     └────────────────────────────┘
               ▲
               │ JSON validado (Zod)
┌──────────────┴──────────────────────────────────────────────┐
│  Jane (Claude Code + skill atelie-conteudo), fora do app     │
│  gera imports/<materia>-<data>.json                          │
└──────────────────────────────────────────────────────────────┘
```

Fluxo de conteúdo completo (D-028): link ou PDF → API de extração → markdown →
Jane → JSON → validador → banco → Gregor. No MVP a extração fica de fora: a
Biblioteca recebe o `.json` pronto ou o `.md` (guardado até a Jane converter).
O Gregor só enxerga dado estruturado já no banco.

Regra de dependência: `web → db → core`. `core` não importa ninguém. `db` não
importa `web`. Se uma tarefa precisar inverter isso, a tarefa está errada.

## Stack

| Camada | Escolha | Por quê | Alternativa descartada |
|---|---|---|---|
| Linguagem | TypeScript estrito em tudo | Um só tipo do banco à tela; `core` compartilha tipos com `web` | Python no motor (duas linguagens, dois toolings) |
| Monorepo | pnpm workspaces | `core` isolado e testável; skills já assumem `packages/*` | App único com pastas (menos tooling, mas `core` acaba importando I/O "só desta vez") |
| Banco | SQLite (libSQL) via `@libsql/client`: arquivo `file:` no PC, no CI e no Docker; Turso grátis em produção (D-036) | Mesmo SQLite do PC à nuvem, trocando só `DATABASE_URL`; um usuário cabe com folga nos 5 GB | `better-sqlite3` (só arquivo local, não serve na Vercel); Postgres/Neon (plano B) |
| Hospedagem | Vercel Hobby, deploy a cada merge na `main` (D-036) | Grátis, não dorme, feita para Next.js | Render free (dorme); PC de casa; Netlify, Firebase, Cloud Run |
| Login | Better Auth + Google, só o e-mail liberado em variável de ambiente (D-036) | Um usuário; o Auth.js v5 segue em beta e passou ao time do Better Auth | Auth.js v5 beta; sem login (D-017) |
| ORM | Drizzle + drizzle-kit | Schema em TS, migrations SQL legíveis, constraints no banco | Prisma (migrations opacas em SQLite) |
| Validação | Zod | Mesmo schema valida import, API e formulários | — |
| Web | Next.js (App Router) + React | Server e client num processo; route handlers servem de API; um `pnpm dev` | Vite + Hono separados (mais limpo, mais processos para manter) |
| Estilo | Tailwind + tokens por tema | Três paletas trocadas por `data-theme`, sem tocar nos componentes | CSS por paleta; cor solta em componente |
| Revisão espaçada | `ts-fsrs` atrás de `core/src/memory/fsrs-adapter.ts`, desde o MVP | Algoritmo publicado, mantido, baseado na curva do esquecimento; não se reimplementa | SM-2 à mão; intervalos fixos |
| Agenda | Google Calendar API (gratuita), ler eventos e criar evento | Planejar usa a agenda real do Márcio | Calendário próprio |
| IDs | ULID | Ordenável por tempo, gerado no cliente, chave de idempotência do import | UUID v4 (não ordena) |
| Testes | Vitest | Rápido, roda nos três pacotes; cobertura por pasta | — |
| Lint | ESLint + Prettier | Config única na raiz | — |
| CI | GitHub Actions + SonarCloud + Docker nos testes | Esteira rígida (`docs/11-esteira.md`) | — |

Versões: fixar no `package.json` com `~` (patch) e atualizar de propósito.

## Estrutura de pastas

```
atelie/
├── CLAUDE.md
├── docs/                      # estes documentos (docs/historico: só leitura)
├── imports/                   # JSON gerado pela Jane (fora do Git; só o README)
├── .claude/skills/            # atelie-gregor, -dados, -conteudo, -web
├── packages/
│   ├── core/                  # Gregor
│   │   ├── src/
│   │   │   ├── params.ts      # todo número de decisão, com origem
│   │   │   ├── types.ts       # estado de entrada e sessão de saída
│   │   │   ├── mastery/       # domínio (5 dimensões) e confiança por Ofício
│   │   │   ├── graph/         # pré-requisitos, desbloqueio, ciclos
│   │   │   ├── memory/        # fsrs-adapter.ts, revisão do Ofício
│   │   │   ├── planner/       # ordenação e sessão do dia (4 blocos)
│   │   │   ├── streak/        # ofensiva
│   │   │   ├── xp/            # XP e nível
│   │   │   └── index.ts      # testes ao lado do código (*.test.ts)
│   │   └── test/fixtures/     # só o seed.json
│   └── db/
│       ├── drizzle/           # migrations: geradas pelo drizzle-kit, revisadas à mão, com a volta (.down.sql)
│       ├── seed/              # conteúdo fictício do seed, um JSON por matéria (no Git, D-079)
│       ├── src/
│       │   ├── schema/        # um arquivo por tabela
│       │   ├── queries/       # consultas nomeadas, parametrizadas
│       │   ├── import/        # validação Zod + importação idempotente
│       │   ├── seed.ts        # cenário de desenvolvimento (seed-history.ts, seed-cli.ts)
│       │   ├── derive-memory.ts   # memória e provas a partir do histórico (rebuild e seed)
│       │   └── rebuild-memory.ts
│       └── test/
└── apps/
    └── web/
        ├── app/
        │   ├── (secoes)/painel | planejar | biblioteca | praticar | ficha
        │   └── api/           # route handlers: sessão, prova, import, agenda
        ├── components/        # rail, menu, cartões, árvore (SVG), prova, ui
        ├── lib/               # cliente de API tipado, formatação, temas
        └── app/globals.css    # tokens das 3 paletas (data-theme) e mapa do Tailwind (D-071)
```

## Fronteiras e contratos

### `core` recebe um snapshot, devolve a sessão

```ts
// packages/core/src/types.ts (resumo; completo em docs/03-gregor.md)
export interface StateSnapshot {
  now: string;                 // ISO, UTC. Nunca Date.now() dentro do core.
  timezone: string;            // "America/Sao_Paulo"
  skills: SkillState[];        // Ofícios com nome, provas, erros e pré-requisitos
  memory: MemoryItem[];        // itens com o cartão do FSRS, ou null
  subjects: SubjectState[];    // matéria, peso e se está arquivada
  attempts: Attempt[];         // todas as tentativas (ofensiva, XP e rodada); `correct` null na Explicação, `awaitingGrade` sem nota
}
export interface DaySession {
  generatedAt: string;
  mode: 'completa' | 'curta';
  blocks: SessionBlock[];      // 4 blocos; cada item com reason: string[]
  waiting: WaitingSkill[];     // Ofícios aguardando, fora do bloco 2, com o motivo (D-119)
  reason: string[];            // resumo, ou "nada a estudar agora"
  params: Record<string, ParamValue>; // auditoria; aceita lista e objeto de números
}
```

`db` monta o `StateSnapshot` a partir das tabelas e grava a `DaySession` em
`plans`/`plan_items`. `web` nunca chama `core` direto para decidir; chama a
rota `/api/session`, que faz `db → core → db`.

### Importação: a única porta de entrada de conteúdo

`imports/*.json` (ou o arquivo enviado pela tela Importar) → `pnpm
import:validate` (Zod) → `pnpm import:run` (transação, idempotente por ULID).
Nenhum INSERT de conteúdo fora disso. O schema está em
`docs/09-schema-importacao.md`.

As notas da Jane para a Explicação entram pela mesma porta (D-104): `pnpm
grades:export` grava as tentativas pendentes em `imports/`, a Jane devolve o
arquivo de notas, e a importação grava as notas e a prova Explicação num lote com
guarda. Não toca em `review_logs` nem em `memory_states`.

### Registro de prova: a única porta de entrada de evidência

`POST /api/review` grava em `review_logs` (append-only) e atualiza
`memory_states` e o domínio do Ofício na mesma transação. Toda prova, cartão
ou tentativa passa por aqui. Sem isso, domínio, XP e ofensiva não mudam.

A rota é à prova de repetição, porque `review_logs` não permite apagar: o app
cria um ULID para cada resposta, que vira o `review_logs.id`. O mesmo envio de
novo não grava outra tentativa e recebe o resultado já gravado; o mesmo ID com
conteúdo diferente é recusado. A comparação é com o que foi enviado (inclusive a
alternativa marcada), vem antes de qualquer outra recusa, e o resultado devolvido
olha o histórico só até aquela tentativa. A gravação é um lote com guarda: se
entrou outra tentativa ou nota, ou o item mudou, a conta é refeita (D-101).

**Hora de abertura** (D-116, D-125). A hora gravada é sempre a do servidor, então a
abertura também é: ao mostrar uma questão, o app pede `POST /api/openings` e guarda o `id`
junto da tentativa pendente; a resposta leva esse `id` em `opening_id`, e o servidor grava
`opened_at` com ela. Abertura que não existe, é de outro item, já está em outra resposta ou
fica depois do envio é recusada com 409 `abertura_invalida`, sem gravar. Sem `opening_id`,
vale a hora do envio, como antes. O contrato do app, para o aluno nunca ficar sem gravar a
resposta (D-118):

- a abertura acompanha a tentativa pendente e não muda nos reenvios: reenvio com o mesmo
  `id` e outra abertura (ou sem ela) é `tentativa_diferente`;
- diante de `abertura_invalida`, o app reenvia sozinho com o mesmo `id` e sem `opening_id`
  (nada foi gravado), sem perguntar nada ao aluno;
- se `POST /api/openings` falhar, a questão abre do mesmo jeito e a resposta vai sem
  `opening_id`;
- cada vez que a questão é mostrada (outra aba, recarga) é uma abertura nova; a que não
  virou resposta fica sem uso.

**Exceção: o seed de desenvolvimento** (D-080). Só em banco local, o `pnpm
db:seed` grava direto em `review_logs`, `proofs`, `memory_states`,
`explanation_grades` e na linha de `imports` das notas. O conteúdo dele entra
pela importação, como o resto.

### Regras de toda rota

Mudança que depende do estado leva a condição na própria gravação, e não numa
leitura feita antes. Rota recusa campo desconhecido na entrada.

Erro sempre em `{ error: { code, message } }`. Banco fora do ar é 503
(`banco_indisponivel`); defeito nosso é 500 (`erro_interno`). As peças comuns
estão em `apps/web/lib/api-erro.ts` e `apps/web/lib/api-pedido.ts` (D-097).

**Só mesma origem:** a gravação recusa `Origin` diferente do `Host` e corpo que
não é `application/json`. Toda rota, leitura inclusive, só atende em `localhost`,
`127.0.0.1` ou nos endereços da variável `ATELIE_HOSTS` (separados por vírgula);
fora deles responde 403 `host_recusado`. Isso barra o site que aponta o próprio
domínio para o PC. **O deploy precisa definir `ATELIE_HOSTS`** (ATL-29). Até o login existir (ATL-85), `pnpm dev` e `pnpm start`
escutam só em `127.0.0.1`: o celular na rede de casa não abre o app. Para voltar,
tire `-H 127.0.0.1` dos scripts de `apps/web/package.json`.

| Rota | O que faz |
|---|---|
| `GET /api/skills?subject=` | matérias e Ofícios com domínio, estado e motivos; sem paginação, porque a Árvore desenha todos |
| `GET /api/skills/[id]` | o Ofício aberto: `study` (`explanation`, `recommendations` com `materialId`, o `material` resolvido ou `null` se foi apagado, `pageFrom`, `pageTo`, `note`; `guidance`; `faq`) e `materials` ligados, com páginas; sem o texto guardado do material. `progress`: uma entrada por dimensão que se aplica, com `proven` e as `parts` (`key`, `done`, `needed`, `exact`) do critério que falta, e `awaitingGrade` na Explicação (D-146). 404 `oficio_inexistente`; só lê (D-145) |
| `GET /api/skills/[id]/exercises?mode=completa\|curta` | a lista de exercícios do Ofício (`mode` padrão `completa`): no bloco 2 da sessão de hoje, a mesma do `GET /api/session` (`inSession: true`); fora dele, com o tempo estimado do Ofício (D-142), sem os itens dos outros blocos e com o teto de Fluência do dia. Traz `skillId`, `skillName`, `inSession`, `minutes`, `learnMinutes`, `reason` e `exercises` (`itemId`, `goal`, `minutes`, `roundId`, `reason` e o `item` com o conteúdo para a questão). A sessão é refeita na hora do plano já gravado, sem gravar nada; a tela pede de novo a cada resposta. 404 `oficio_inexistente`; 409 `oficio_bloqueado` (com `reason`) e `materia_arquivada` (D-147) |
| `GET /api/items?skill=&kind=&limit=&cursor=` | itens por ID, 50 por página, até 100 |
| `GET /api/items?ids=a,b,c` | os itens dessa lista (até 100, sem repetir), na ordem pedida, para a tela de Cartões; arquivado e inexistente ficam fora e voltam em `missing`. Não se junta com os outros filtros: 400 (D-149) |
| `GET /api/items?due=true` | os vencidos, na ordem do Gregor, com o `total`; sem cursor, porque a lista encolhe a cada resposta |
| `GET /api/progress` | XP, nível e ofensiva (a ofensiva soma a prática livre, D-151), e `mastery`: o domínio geral (`overall`, só as matérias ativas) e por matéria (`subjects`, com `subjectId`, `name` e `archived`), cada um com `skills`, `byStatus` (Ofícios em cada estado), `proven`, `applicable` e `percent` = ⌊100 × provadas ÷ que se aplicam⌋, `null` sem Ofício (D-148) |
| `GET /api/practice?mode=completa\|curta` | a prática livre de agora: `{ available, items, reason }`, com `itemId`, `skillId` e `dueAt` (a próxima revisão, que a prática não muda). Só aparece quando a sessão do dia (a escolhida, ou a do `mode`, padrão `completa`) tem os 4 blocos pulados; o conteúdo vem de `GET /api/items?ids=`. Só lê (D-151) |
| `GET /api/jane-requests` | o que pedir à Jane pelo Duet: `{ requests, prompt }`. `requests` tem um aviso para as Explicações sem nota (`kind: "explicacoes"`, `count`) e um por Ofício com dimensão sem conteúdo, aguardando ou não (`kind: "conteudo"`, com `skillId`, `skillName`, `subjectId`, `subjectName`, `waiting` e `needs`: `dimension`, `cause` `sem_exercicios`/`sem_problemas`/`sem_itens`, `lacking`, `reason`), os aguardando primeiro; cada um com `text` para a tela e `prompt` para colar no Duet. `prompt` junta todos num texto só para o "copiar tudo", com os Ofícios em grupos de até 3 da mesma matéria e os passos do PC uma vez (`null` sem pedido). Só lê, não grava plano; sem paginação, porque cabe em candidatos + 1 (D-134, D-136, D-137) |
| `GET /api/session?mode=completa\|curta` | a sessão do dia e o `planId`, gravados em `plans` e `plan_items`; o plano vale para o dia: sem mudança no estado, a mesma chamada devolve o mesmo plano. Traz também `recommended` (o plano recomendado do `mode`), `chosen` (a escolha de hoje, ou `null`) e `options` (matérias ativas com `subjectId`, `name` e `archived`, mais as arquivadas da escolha; `minutes` com os totais de Completa e Curta e o teto `max`; `methods`). Com escolha de hoje, ela manda na sessão e o `mode` só troca o `recommended` (D-132, D-133) |
| `PUT /api/session/plan` | guarda o plano escolhido do dia, no formato do `CustomPlan` (`mode`, `minutes`, `subjects` com `subjectId` e `minutes`, `methods` com os 4 métodos), e devolve a sessão no formato do GET, com o `recommended` do `mode` da escolha (padrão `completa`). Trocar no mesmo dia vale o último. Só `{ mode }` ou `{}` não é escolha e **não apaga** a de hoje (D-139): com ela, `{ mode }` troca só o modo dela (e o `recommended` mostrado) e `{}` não muda nada; sem ela, nada é gravado e vale a sessão do modo. Assim o "Começar" pode mandar sempre o PUT. Valor estranho (negativo, fração, enorme, matéria inexistente ou arquivada) é ajustado pelo Gregor, com motivo em `plan.reason` e `notices` (`{ subjectId, text }`: o aviso de matéria leva o `subjectId` e a tela põe o nome de `options`, D-138); só o formato errado é recusado: 400 (`campo_desconhecido`, `entrada_invalida`, `json_invalido`; número infinito, mais de 100 matérias ou `subjectId` com mais de 100 caracteres contam como formato errado), 403 `origem_recusada` de outro site e 415 `tipo_invalido`; nada gravado (D-118, D-133) |
| `DELETE /api/session/plan?mode=completa\|curta` | apaga o plano escolhido do dia (o "Usar o recomendado" da janela) e devolve a sessão no formato do GET daquele `mode`. Idempotente: sem escolha, dá o mesmo, 200. Mesma conferência de origem das gravações (403 `origem_recusada`); `mode` ausente ou estranho e parâmetro desconhecido são 400 (D-139) |
| `GET/PUT /api/settings` | `tema` e `fuso_horario`, um ou os dois |
| `POST /api/openings` | registra que a questão foi aberta, pela hora do servidor: `{ "item_id" }`. Devolve `id`, `itemId` e `openedAt`. Item inexistente é 404 `item_inexistente`; arquivado, 409 `item_arquivado`. Cada pedido é uma abertura nova (D-125) |
| `POST /api/review` | grava uma resposta: `id`, `item_id`, `mode`, `answer_ms` e, conforme o item, `choices`, `correct`, `grade`, `response`, `followup_answer`, `reasoning`, `round_id`, `viewed_solution`, `timed`, `session_id`, `opening_id` (opcional, D-125) e `free_practice` (padrão `false`; com `true`, a resposta é de prática livre: só conta para a ofensiva, sem prova, XP nem revisão nova; item fora da prática livre é 409 `fora_da_pratica_livre`, D-151). Devolve `correct`, `awaitingGrade`, `proofsEarned`, `unlocked`, `dominated`, `xpGained`, `nextDueAt` e `streak` |
| `GET /api/round?skill=` | a rodada de problemas do Ofício, começada ou nova: `roundId`, `itemIds` que faltam, `answered` e o motivo |
| `POST /api/import` | um arquivo em multipart (campo `file`, até 4 MB, cabeçalho `x-atelie-import: 1`): `.json` passa pela importação, de conteúdo ou de notas da Jane (campo `type`; a resposta traz as notas novas e puladas e as provas conquistadas); `.md` guarda o texto no banco. Problemas e avisos: os 100 primeiros, com `issuesTotal` e `warningsTotal` |

### Google Agenda

Rota em `apps/web/app/api/agenda`, só no servidor. "Conectar Google Agenda" é
feito uma vez, em configuração (não é login do app); o servidor guarda o acesso
fora do Git. Lê os eventos da semana e cria **um** evento por sessão do dia.
Riscos a validar num ticket de teste: validade do acesso em modo teste do
Google, onde guardar o segredo (A-007).

## Dados em disco

- Produção: banco no Turso (D-036). O disco da Vercel não guarda nada entre
  acessos, então nenhum arquivo do app vive lá. Backup: `turso db export`
  gera um arquivo SQLite local (a restauração grátis do Turso cobre só 1 dia;
  rotina no ATL-30).
- PC, CI e Docker: `data/atelie.db` (arquivo `file:` do libSQL). Backup:
  copiar o arquivo com o app parado, ou `VACUUM INTO` com ele rodando.
- Acervo no MVP: o texto do `.md` fica no banco; PDF fica para depois
  (D-028, D-036). `data/acervo/` só existe no PC.
- `imports/` fora do Git (só o `README.md` é versionado, D-053): o JSON gerado
  pela Jane é conteúdo real de estudo. O histórico do conteúdo é o banco.
  Segredos também ficam fora do Git.

## Execução

Uso: o app roda na Vercel (`*.vercel.app`, nome no ATL-29) com o banco no
Turso e login obrigatório; PC e celular acessam pela internet (D-035, D-036).
Os segredos (Turso, Google, e-mail liberado) ficam nas variáveis de ambiente
da Vercel, nunca no Git. Desenvolvimento: `pnpm dev` no PC com o banco em
arquivo local; nunca expor o PC com port-forward. Docker só nos testes do PR
(`docs/11-esteira.md`).

## Ordem de construção

Segue `docs/08-roadmap.md` (9 épicos do Jira, ATL-4 a ATL-12; o deploy
gratuito com login é o épico Infra e Deploy, D-035). Resumo da dependência:

1. Esteira e fundação (repositório, CI, Sonar, Docker de teste).
2. Identidade visual: tokens das 3 paletas e protótipo aprovado, antes do front.
3. `packages/db` schema v1 + migration + seed + importação. Sem isso nada roda.
4. `packages/core`: domínio, desbloqueio, FSRS, sessão do dia, ofensiva, XP.
5. `apps/web`: Painel → Praticar → registro. Primeiro ciclo completo.
6. Biblioteca (importar `.json` e `.md`), Ficha (Árvore), Planejar (Google).
7. Depois do MVP: extração de PDF, leitor, Evolução, plano da semana, chat da
   Jane.

Depois do MVP, nenhuma fase nova sem o MVP em uso real por duas semanas.

## Riscos arquiteturais e mitigação

| Risco | Mitigação |
|---|---|
| `core` vaza I/O "só para pegar a data" | ESLint do `packages/core` barra imports de I/O, relógio, sorteio e fuso da máquina (D-082) + regra em CLAUDE.md + `expectDeterministic` nos testes |
| Schema muda toda semana e migrations viram bagunça | Schema v1 fecha cedo; depois só migration aditiva; `review_logs` só ganha coluna: não é recriada e nenhuma linha dela muda (D-125) |
| FSRS calibrado com dados ruins | `memory_states` é cache; `memory:rebuild` reconstrói dos logs quando a versão do algoritmo mudar |
| Next.js pesado para o PC de casa | Medir no primeiro ciclo (A-005); se pesar, trocar por Vite + Hono sem tocar em `core`/`db` |
| Google "modo teste" derruba o acesso | Ticket de teste antes do épico do Planejar (A-007) |
| Uma paleta quebra o contraste | Teste automático de contraste das 3 paletas no CI |
| Todas as tentativas no snapshot crescem | Paginar só se a medição mostrar lentidão; ofensiva e XP são cache reconstruível se precisar |

## Padrões de UI que a arquitetura assume

- **Sidebar dupla**: rail fixo com as 5 abas; menu contextual por aba, que some
  quando a aba tem um item só. No celular, rail vira barra inferior e o menu
  vira gaveta.
- **3 cliques**: Painel → Começar → Prova é 2. Painel → Ofício → Material é 2.
  Qualquer fluxo acima de 3 é bug de navegação.
- **Três paletas escuras**: troca por `data-theme` no `<html>`, valor lido de
  `settings.tema`. Componentes só conhecem tokens (`docs/05-atelie.md`).
