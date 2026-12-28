// Contrato do Gregor: o que entra e o que sai (docs/03-gregor.md, "Entrada e
// saída"). O StateSnapshot sobrevive a ida e volta por JSON: sem Date, Map ou função.

export type ISODate = string; // "2026-11-19T09:00:00.000Z"
export type ULID = string;

// As 5 dimensões de domínio (D-022). Cada uma é um tipo de prova.
export type ProofKind =
  | 'conceitual' // compreensão conceitual
  | 'fluencia' // fluência procedimental
  | 'problemas' // resolução de problemas
  | 'autonomia' // sem consultar
  | 'explicacao'; // explicar com as próprias palavras

export interface Proof {
  kind: ProofKind;
  at: ISODate;
  itemId: ULID;
}

export interface SkillState {
  id: ULID;
  subjectId: ULID;
  name: string; // usado nos motivos
  depth: number; // distância da raiz na Árvore
  prereqIds: ULID[];
  notApplicable: ('fluencia' | 'problemas' | 'explicacao')[]; // marcado pela Jane (D-043)
  proofs: Proof[]; // provas conquistadas (derivado de review_logs)
  errors: ISODate[]; // exercícios válidos errados (para o reforço); cartão não entra
  estimatedMinutes: number; // 10–40, vem do conteúdo
  hasStudy: boolean; // tem texto de estudo, lido na fase Aprender (D-056)
}

// Retorno de mastery: quanto do Ofício foi provado, e quanto confiar nisso.
export interface Mastery {
  dimensions: number; // 0 a 5, só as que se aplicam
  applicable: number; // 2 a 5: 5 menos as que a Jane marcou "não se aplica"
  confidence: number; // 0 a 1
  missing: ProofKind[]; // o que falta para Dominado
  reason: string[];
}

// Estado do Ofício na Árvore. "Precisa revisar" é um marcador à parte, não um estado.
export type SkillStatus = 'bloqueado' | 'disponivel' | 'em_pratica' | 'liberado' | 'dominado';

export interface SkillStatusResult {
  status: SkillStatus;
  reason: string[];
}

export type ItemKind = 'multipla_escolha' | 'cartao' | 'aberta';
// Marcado pela Jane (D-057); null = exercício geral, só vale para a Autonomia.
export type ItemDimension = 'conceitual' | 'fluencia' | 'problemas' | 'explicacao';
export type ItemEvidence = 'reconhecimento' | 'interpretacao' | 'representacao' | 'discriminacao';
export type ItemCategory = 'rotineira' | 'nao_rotineira' | 'transferencia';

export type Grade = 1 | 2 | 3 | 4; // Errei, Difícil, Bom, Fácil

// Estado do FSRS, com os campos de memory_states. Só o adaptador os interpreta.
export interface MemoryCard {
  dueAt: ISODate; // próxima revisão
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  state: 0 | 1 | 2 | 3; // New, Learning, Review, Relearning
  lastReviewAt: ISODate;
}

export interface MemoryItem {
  itemId: ULID;
  skillId: ULID;
  kind: ItemKind;
  dimension: ItemDimension | null; // cartão é sempre null
  category: ItemCategory | null; // só em item de problemas
  // null = sem revisão agendada. Não quer dizer inédito: item visto só com a
  // solução aberta também não tem cartão.
  card: MemoryCard | null;
}

// Armadilha: cartão de alternativas ligado a um exercício do mesmo Ofício (D-113, D-124).
// Fica fora de `memory`; as tentativas nela entram em `attempts` como cartão. É o teste de
// fixação do exercício de origem, na data do cartão dela (D-130).
export interface TrapItem {
  itemId: ULID;
  skillId: ULID;
  trapOf: ULID; // exercício de origem, nunca arquivado
  archived: boolean; // armadilha arquivada: sai do uso, mas liga as tentativas dela à origem
  card: MemoryCard | null; // o FSRS da armadilha; null = sem revisão agendada
}

export interface SubjectState {
  id: ULID;
  weight: number; // 0–100, soma 100
  // Encerrada: a sessão não agenda nada dela, mas os Ofícios valem como pré-requisito.
  archived: boolean;
}

// Uma tentativa registrada (de review_logs).
export interface Attempt {
  skillId: ULID;
  itemId: ULID;
  at: ISODate;
  correct: boolean | null; // null = Explicação: o app não corrige, então não é acerto nem erro
  viewedSolution: boolean;
  kind: 'exercicio' | 'cartao';
  grade: Grade | null; // só em cartão
  cardTry: 1 | 2 | 3 | null; // tentativas usadas; null em exercício e em cartão dissertativo
  writtenChars: number; // tamanho da resposta sem espaços nas pontas; 0 se não escreveu
  roundId: ULID | null; // rodada da Resolução de problemas
  proofsEarned: ProofKind[]; // provas que esta tentativa conquistou
  // Explicação sem solução vista e sem nota da Jane importada até `now`; false no resto (D-119).
  awaitingGrade: boolean;
  // Hora em que o servidor registrou a abertura da questão (D-116, D-125); ausente ou `null`
  // quando o app não mandou abertura, e aí vale `at`.
  openedAt?: ISODate | null;
}

export interface StateSnapshot {
  now: ISODate;
  timezone: string; // "America/Sao_Paulo"
  skills: SkillState[];
  memory: MemoryItem[]; // itens ativos, sem as armadilhas
  traps: TrapItem[]; // em ordem de itemId; sem as de origem arquivada
  subjects: SubjectState[];
  attempts: Attempt[]; // todas menos a prática livre (D-151), em ordem; alimenta XP e, com a livre, a ofensiva
}

// Notas da Jane para a Explicação, de 0 a 2 por critério.
export type RubricCriterion =
  'correcao' | 'justificativa' | 'coerencia' | 'aplicacao' | 'limitacoes';
export type RubricScores = Record<RubricCriterion, 0 | 1 | 2>;

export interface ReviewHistoryEntry {
  reviewLogId: ULID;
  itemId: ULID;
  at: ISODate;
  correct: boolean | null; // null = Explicação, como em Attempt
  viewedSolution: boolean;
  answerMs: number;
  reasoningChars: number; // tamanho do raciocínio sem espaços nas pontas; 0 se não escreveu
  roundId: ULID | null; // rodada da Resolução de problemas
  kind: ItemKind;
  dimension: ItemDimension | null;
  evidence: ItemEvidence | null; // só em item conceitual
  category: ItemCategory | null; // só em item de problemas
  expectedSeconds: number | null; // só em item de fluência; null = sem relógio
  rubric: RubricScores | null; // null = sem avaliação da Jane
  openedAt?: ISODate | null; // como em Attempt: a abertura registrada pelo servidor
}

// O histórico de um Ofício só, em ordem. Fica fora do StateSnapshot: só as provas o usam.
export type ReviewHistory = ReviewHistoryEntry[];

// Retorno de evaluateProofs: a prova e a tentativa que completou o critério.
export interface EarnedProof {
  kind: ProofKind;
  reviewLogId: ULID;
}

// Retorno de streak: a ofensiva, em dias seguidos.
export interface Streak {
  current: number; // termina hoje, ou ontem se hoje ainda não tem tentativa
  best: number; // o recorde
  activeToday: boolean;
}

// Retorno de level: a barra é xpInLevel / (xpInLevel + xpToNext).
export interface Level {
  level: number; // começa em 1
  xpInLevel: number; // já ganho neste nível
  xpToNext: number; // o que falta para o próximo, não o custo do nível
}

// Gerador com semente, em [0, 1). Só embaralha itens dentro de um Ofício.
export type Rng = () => number;

export type SessionMode = 'completa' | 'curta';
export type BlockKind = 'revisao_previa' | 'materia_nova' | 'reforco' | 'cartoes';

// Um exercício da lista do bloco 2 (D-122), na ordem em que o aluno faz.
export interface PlannedExercise {
  itemId: ULID;
  goal: ProofKind | null; // a prova que ele busca; null = prática do que já foi provado
  minutes: number; // estimado, de ITEM_MINUTES
  // Em problema: a rodada aberta do Ofício, ou null se é rodada nova (o app dá o ID, D-093).
  // null fora dos problemas.
  roundId: ULID | null;
  reason: string[];
}

export interface SessionItem {
  skillId: ULID;
  itemIds: ULID[]; // itens a praticar; no bloco 2, os de `exercises`, na mesma ordem
  minutes: number;
  // Parte de `minutes` que é a fase Aprender, antes da prova; 0 = sem a fase (D-094).
  learnMinutes: number;
  exercises: PlannedExercise[]; // a lista do bloco 2; vazia nos outros blocos
  reason: string[]; // ex.: ["3 itens vencidos há 2 dias"]
  breakdown: Record<string, number>; // cada termo da ordenação, para auditoria
}

export interface SessionBlock {
  block: 1 | 2 | 3 | 4;
  kind: BlockKind;
  minutes: number; // duração total do bloco nesta sessão
  items: SessionItem[];
  skipped: boolean; // true = bloco vazio, pulado
  reason: string[]; // sempre preenchido, inclusive quando pulado
}

export type ParamValue =
  number | boolean | string | readonly number[] | Readonly<Record<string, number>>;

// Por que um Ofício está aguardando (D-119).
export type WaitCause = 'nota_da_jane' | 'sem_problemas' | 'sem_exercicios';

// Ofício candidato ao bloco 2 sem nada que o aluno possa fazer nele hoje. Não é estado da Árvore.
export interface WaitingSkill {
  skillId: ULID;
  causes: WaitCause[]; // na ordem das dimensões
  since: ISODate | null; // hora da Explicação que espera a nota; null sem ela
  reason: string[];
}

// O que pedir à Jane para uma dimensão que falta (D-136). `sem_itens` não para o Ofício:
// não é `WaitCause` (D-119). A nota da Jane fica no aviso das Explicações, fora daqui.
export type ContentCause = 'sem_exercicios' | 'sem_problemas' | 'sem_itens';

export interface ContentNeed {
  skillId: ULID;
  waiting: boolean; // o Ofício está aguardando (fora do bloco 2)
  needs: {
    dimension: ProofKind;
    cause: ContentCause;
    lacking: number | null; // quantos de Fluência faltam; null nas outras causas
    reason: string; // o que falta, nas palavras do Gregor
  }[]; // na ordem das dimensões; nunca vazia
}

// Os métodos do plano de estudo (D-117): leitura e exercícios são o bloco 2, revisões são os
// blocos 1 e 3, cartões é o bloco 4.
export type StudyMethod = 'leitura' | 'exercicios' | 'revisoes' | 'cartoes';

// Uma escolha do plano: os minutos e o porquê.
export interface PlanChoice {
  minutes: number;
  reason: string[];
}

// Uma matéria do plano; `minutes` são os dela no bloco 2. 0 = fora hoje, com o motivo.
export interface PlanSubject extends PlanChoice {
  subjectId: ULID;
}

// O plano de estudo do dia (D-117, D-127): o recomendado, lido da sessão, ou o aplicado.
export interface StudyPlan {
  source: 'recomendado' | 'personalizado';
  minutes: number; // o total
  subjects: PlanSubject[]; // na ordem da divisão do bloco 2; as sem Ofício por último
  methods: Record<StudyMethod, PlanChoice>;
  reason: string[];
}

// O plano que o aluno monta na janela (D-117). Nada é recusado: o Gregor ajusta com motivo (D-118).
export interface CustomPlan {
  mode?: SessionMode; // de qual recomendado partir; padrão `completa`
  minutes?: number; // o total
  subjects?: { subjectId: ULID; minutes?: number }[];
  methods?: Partial<Record<StudyMethod, number>>;
}

// Um aviso do plano personalizado (D-138). `subjectId` é o da matéria escolhida de que ele fala,
// e a tela põe o nome (o Gregor não o recebe, D-123); `null` nos avisos gerais.
export interface PlanNotice {
  subjectId: ULID | null;
  text: string; // sem o nome da matéria
}

export interface DaySession {
  generatedAt: ISODate;
  mode: SessionMode;
  blocks: SessionBlock[]; // sempre 4, na ordem fixa
  waiting: WaitingSkill[]; // Ofícios fora do bloco 2 por estarem aguardando, na ordem da seção 4
  plan: StudyPlan; // o plano desta sessão: as escolhas, com os motivos
  notices: PlanNotice[]; // avisos curtos do plano personalizado; vazio na sessão do modo
  reason: string[]; // o resumo da sessão, ou "nada a estudar agora"
  params: Record<string, ParamValue>; // cópia dos params usados
}
