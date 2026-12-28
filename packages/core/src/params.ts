// Todo número de decisão do Gregor, com a origem (docs/03-gregor.md, seção 10).
// HIPÓTESE = valor escolhido, a rever com o uso. EVIDÊNCIA = sustentado pela linha C-xx.
import type {
  BlockKind,
  Grade,
  ItemCategory,
  ItemDimension,
  RubricCriterion,
  SessionMode,
} from './types';

// Domínio e desbloqueio

/** HIPÓTESE (2026-11): duas dimensões diferentes liberam o próximo Ofício. C-14 sustenta o termo, não o valor. */
export const UNLOCK_MIN_DIMENSIONS = 2;
/** HIPÓTESE (D-038): por quantos dias um erro pesa na confiança. C-15 sustenta a confiança, não o valor. */
export const ERROR_WINDOW_DAYS = 14;
/** HIPÓTESE (D-038): quanto cada erro recente tira da confiança. C-15 não traz o valor. */
export const ERROR_PENALTY_EACH = 0.1;
/** HIPÓTESE (D-038): teto da penalidade por erro. C-15 não traz o valor. */
export const ERROR_PENALTY_MAX = 0.3;

// Memória

/** HIPÓTESE: meta de retenção. C-17 sustenta o esquecimento, não o valor. */
export const RETENTION_TARGET = 0.9;
/** HIPÓTESE: nota do FSRS para questão errada. C-03 sustenta o FSRS, não a conversão. */
export const QUESTION_GRADE_WRONG = 1 satisfies Grade;
/** HIPÓTESE: nota do FSRS para questão certa. C-03 sustenta o FSRS, não a conversão. */
export const QUESTION_GRADE_CORRECT = 3 satisfies Grade;

// Dia da tentativa

/**
 * HIPÓTESE (D-116, D-126): a resposta enviada depois da meia-noite conta no dia da abertura
 * quando foi aberta no dia anterior até estes minutos antes do envio (inclusive). Sem C-xx. Com
 * 120, a abertura que conta é depois das 22h e o envio antes das 2h.
 */
export const OPENING_TOLERANCE_MINUTES = 120;

// Provas (docs/03-gregor.md, seção 9)

/** EVIDÊNCIA: C-04. Validador recusa item sem explicação. */
export const FEEDBACK_REQUIRED = true;
/** HIPÓTESE (D-042): acerto mais rápido que isto, em ms, pede raciocínio escrito na Autonomia. C-06. */
export const FAST_ANSWER_MS = 3000;
/** HIPÓTESE (D-042): tamanho mínimo do raciocínio escrito. C-06. */
export const REASONING_MIN_CHARS = 15;
/** HIPÓTESE (D-043): evidências conceituais diferentes, de 4 possíveis. C-19. */
export const CONCEPT_MIN_EVIDENCES = 3;
/** HIPÓTESE (D-043): dias de calendário diferentes na Compreensão conceitual. C-19. */
export const CONCEPT_MIN_DAYS = 2;
/** HIPÓTESE (D-043): quantos exercícios de procedimento, dos últimos, a Fluência olha. C-19. */
export const FLUENCY_WINDOW = 10;
/** HIPÓTESE (D-043): acertos exigidos dentro da janela da Fluência. C-19. */
export const FLUENCY_MIN_CORRECT = 9;
/** HIPÓTESE (D-043): dias de calendário diferentes na Fluência. C-19. */
export const FLUENCY_MIN_DAYS = 2;
/** HIPÓTESE (D-043): exercícios por dia, no mínimo, na Fluência. C-19. */
export const FLUENCY_MIN_PER_DAY = 4;
/** HIPÓTESE (D-114, D-121): exercícios diferentes, certos ou não, entre os da janela da Fluência. C-19. */
export const FLUENCY_MIN_DISTINCT_ITEMS = 6;
/** HIPÓTESE (D-043): o acerto conta até este múltiplo do tempo esperado do item. C-10. */
export const FLUENCY_TIME_FACTOR = 2;
/** HIPÓTESE (D-043): composição da rodada de problemas inéditos. C-08 sustenta a transferência, não os números. */
export const PROBLEM_ROUND = {
  rotineira: 2,
  nao_rotineira: 2,
  transferencia: 1,
} as const satisfies Record<ItemCategory, number>;
/** HIPÓTESE (D-043): acertos exigidos na rodada, com a transferência entre eles. C-08, C-19. */
export const PROBLEM_MIN_CORRECT = 4;
/** HIPÓTESE (D-043): soma mínima da rubrica da Explicação, de 10. C-07, C-19. */
export const EXPLAIN_MIN_TOTAL = 8;
/** HIPÓTESE (D-043): nota mínima em cada critério da rubrica, de 0 a 2. C-07, C-19. */
export const EXPLAIN_MIN_SCORES = {
  correcao: 2,
  justificativa: 2,
  coerencia: 1,
  aplicacao: 1,
  limitacoes: 0,
} as const satisfies Record<RubricCriterion, number>;

// Cartão

/** HIPÓTESE (D-043): tentativas no cartão de alternativas. Sem C-xx. */
export const CARD_MAX_TRIES = 3;
/** HIPÓTESE (D-043): teto da nota para quem acertou na 1ª, na 2ª e na 3ª tentativa. Sem C-xx. */
export const CARD_GRADE_CAP_BY_TRY = [4, 2, 2] as const satisfies readonly Grade[];
/** HIPÓTESE (D-043): teto da nota para quem esgotou as tentativas. Sem C-xx. */
export const CARD_GRADE_CAP_EXHAUSTED = 1 satisfies Grade;
/** HIPÓTESE (D-043): texto mínimo para o cartão dissertativo dar XP. Sem C-xx. */
export const CARD_WRITTEN_MIN_CHARS = 20;

// Sessão do dia

/** HIPÓTESE (D-038): teto de minutos por bloco na sessão Completa. Sem C-xx. */
export const BLOCK_MINUTES_FULL = {
  revisao_previa: 15,
  materia_nova: 50,
  reforco: 30,
  cartoes: 20,
} as const satisfies Record<BlockKind, number>;
/** HIPÓTESE (D-038): teto na sessão Curta. Escrito à mão: a metade da Completa, arredondada para cima. */
export const BLOCK_MINUTES_SHORT = {
  revisao_previa: 8,
  materia_nova: 25,
  reforco: 15,
  cartoes: 10,
} as const satisfies Record<BlockKind, number>;
/**
 * HIPÓTESE (D-128): teto do tempo total do plano personalizado, em minutos. Sem C-xx: o dobro
 * da Completa (115), arredondado. Acima disso o Gregor corta, com motivo, em vez de recusar.
 */
export const PLAN_MAX_MINUTES = 240;
/**
 * HIPÓTESE (D-150, ATL-239): minutos que o bloco 1 pode tirar do bloco 2 quando a fila de
 * revisões não cabe nele, depois de usar o que sobra dos blocos 3 e 4. Sem C-xx: medido na
 * simulação de 8 semanas com 85% de acerto fixo, em 5 sementes
 * (planos/ATL-239-fila-de-revisoes.md); com 6 (3 na Curta) a fila cresce bem mais devagar e as
 * provas caem 8% na média (2% na Curta).
 */
export const REVIEW_FROM_NEW_MAX = { completa: 6, curta: 3 } as const satisfies Record<
  SessionMode,
  number
>;
/** HIPÓTESE (docs/03-gregor.md, seção 5): minutos por mini exercício de revisão. Sem C-xx. */
export const MIN_PER_MINI = 2;
/** HIPÓTESE (docs/03-gregor.md, seção 5): minutos por cartão. Sem C-xx. */
export const MIN_PER_CARD = 1.5;
/** HIPÓTESE (D-094): minutos de leitura na fase Aprender. Inferência, sem C-xx. */
export const LEARN_MINUTES = 10;
/** HIPÓTESE (D-094): parte do tempo do Ofício que a fase Aprender pode ocupar. Inferência, sem C-xx. */
export const LEARN_MAX_SHARE = 0.5;
/**
 * HIPÓTESE (D-113, escolha do Márcio): acertos seguidos nos testes de fixação, um por dia, para
 * o exercício acertado no reforço fixar (D-130). Sem C-xx. As datas dos testes vêm do FSRS.
 */
export const FIXATION_HITS = 3;
/** HIPÓTESE (D-111): cartões novos (sem revisão agendada) por dia de calendário no bloco 4. Sem C-xx. */
export const NEW_CARDS_PER_DAY = 5;
/**
 * HIPÓTESE (D-123): fatia mínima de cada matéria no bloco 2. Sem C-xx. 10 é o que mantém a
 * divisão 60/40 inteira na Curta (25 × 0,4 = 10); cabem 5 matérias na Completa e 2 na Curta,
 * e as outras entram em rodízio.
 */
export const SUBJECT_MIN_MINUTES = 10;
/**
 * HIPÓTESE (D-122): minutos por exercício na lista do bloco 2, pela dimensão do item; `geral`
 * é o exercício sem dimensão. Sem C-xx. O teto de Fluência por dia não é parâmetro: sai de
 * `FLUENCY_WINDOW − FLUENCY_MIN_PER_DAY`, o que um dia pode pôr na janela junto com o outro.
 */
export const ITEM_MINUTES = {
  conceitual: 2,
  fluencia: 2,
  problemas: 5,
  explicacao: 10,
  geral: 2,
} as const satisfies Record<ItemDimension | 'geral', number>;
/** HIPÓTESE (D-122): Explicações por Ofício por dia de calendário na lista do bloco 2. Sem C-xx. */
export const EXPLANATIONS_PER_DAY = 1;

/**
 * HIPÓTESE (D-151): itens na lista da prática livre. Sem C-xx: o bastante para alguns minutos
 * de prática, que só valem para a ofensiva.
 */
export const FREE_PRACTICE_ITEMS = 10;
/**
 * HIPÓTESE (D-151): dias até a próxima revisão para o item de dimensão ainda sem prova entrar
 * na prática livre (o "intervalo longo" do ATL-224). Sem C-xx: praticar perto da revisão
 * deixaria a revisão mais fácil do que o FSRS espera.
 */
export const FREE_PRACTICE_MIN_DAYS = 7;

// XP e nível: sem base científica (D-021), valores mantidos pela D-060

/** HIPÓTESE (D-038): acerto válido em exercício. */
export const XP_CORRECT = 10;
/** HIPÓTESE (D-038): bônus por prova conquistada, somado ao acerto. */
export const XP_PROOF_BONUS = 40;
/** HIPÓTESE (D-043): cartão de alternativas, acerto na 1ª tentativa. */
export const XP_CARD_TRY_1 = 7;
/** HIPÓTESE (D-043): cartão de alternativas, acerto na 2ª tentativa. */
export const XP_CARD_TRY_2 = 5;
/** HIPÓTESE (D-043): cartão de alternativas, acerto na 3ª tentativa. */
export const XP_CARD_TRY_3 = 3;
/** HIPÓTESE (D-043): cartão dissertativo com o mínimo escrito. */
export const XP_CARD_WRITTEN = 3;
/** HIPÓTESE (D-038): subir do nível n para o n + 1 custa isto vezes n. */
export const LEVEL_COST_STEP = 100;
