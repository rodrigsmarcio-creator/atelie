import { findCycles } from '@atelie/core';
import type { Db } from '../client';
import { checkContentFile, type CheckIssue, type CheckResult, type ExistingContext } from './check';
import { loadGradesState, validateGrades } from './grades';
import { citedMaterials } from './material';
import type { ContentFile, ParsedImportFile } from './schema';
import { loadImportState, type ImportState, type StateExam } from './state';

// Conferência do arquivo contra o banco (docs/09-schema-importacao.md). Soma o
// que o `check.ts` já confere sozinho (ID repetido, quantidade de itens, avisos)
// com o que só o banco sabe: pré-requisito, ciclo, `depth` e conflitos de ID e
// nome. `validateContent` é pura sobre o estado lido; só `validateImportFile`
// toca no banco, e só para ler.

/**
 * Os campos de prova que o arquivo mudaria num item que já existe. O XP, a revisão e as
 * provas são refeitos do histórico com os valores atuais do item: trocar um deles mudaria o
 * passado (D-098).
 */
export function changedExamFields(item: ContentFile['items'][number], exam: StateExam): string[] {
  const pairs: [name: string, next: unknown, current: unknown][] = [
    ['kind', item.kind, exam.kind],
    ['dimension', item.dimension ?? null, exam.dimension],
    ['category', item.category ?? null, exam.category],
    ['evidence', item.evidence ?? null, exam.evidence],
    ['expected_seconds', item.expected_seconds ?? null, exam.expectedSeconds],
    // Virar armadilha, deixar de ser ou trocar de origem muda o papel das tentativas (D-124).
    ['trap_of', item.trap_of ?? null, exam.trapOf],
  ];
  return pairs.filter(([, next, current]) => next !== current).map(([name]) => name);
}

// Máximo de armadilhas ativas por exercício (D-124). A fixação usa uma por ciclo e, depois de um
// novo erro, a nunca tentada (D-130): três cobrem os equívocos comuns de um exercício sem deixar
// o Ofício crescer além do limite de itens, que não conta armadilha.
const TRAPS_PER_EXERCISE = 3;

type OriginView = { skillId: string; kind: string; dimension: string | null; archived: boolean };

// Recusa 29: a origem da armadilha existe, está ativa, é do mesmo Ofício e é exercício
// (nem cartão, o que inclui outra armadilha, nem Explicação); no máximo 3 armadilhas ativas
// por exercício; e o exercício com armadilha no banco não vira cartão nem Explicação.
function checkTraps(file: ContentFile, state: ImportState): CheckIssue[] {
  const errors: CheckIssue[] = [];
  const fileItems = new Map(file.items.map((item) => [item.id, item]));
  // O arquivo é a verdade dos itens que traz; o banco diz só se o item está arquivado.
  const originOf = (originId: string): OriginView | undefined => {
    const inDb = state.trapOrigins.get(originId);
    const inFile = fileItems.get(originId);
    if (inFile === undefined) return inDb;
    return {
      skillId: inFile.skill_id,
      kind: inFile.kind,
      dimension: inFile.dimension ?? null,
      archived: inDb?.archived ?? false,
    };
  };
  const isExercise = (item: { kind: string; dimension: string | null }) =>
    item.kind !== 'cartao' && item.dimension !== 'explicacao';

  // Armadilhas ativas por origem depois da importação: as do arquivo e as do banco que ele
  // não traz. Armadilha arquivada no banco continua arquivada ao ser reimportada.
  const archivedInDb = new Set(state.traps.filter((t) => t.archived).map((t) => t.id));
  const activeByOrigin = new Map<string, number>();
  const countFor = (originId: string) =>
    activeByOrigin.set(originId, (activeByOrigin.get(originId) ?? 0) + 1);
  for (const item of file.items) {
    if (item.trap_of !== undefined && !archivedInDb.has(item.id)) countFor(item.trap_of);
  }
  for (const trap of state.traps) {
    if (!trap.archived && !fileItems.has(trap.id)) countFor(trap.trapOf);
  }
  const reportedMax = new Set<string>();

  file.items.forEach((item, i) => {
    const originId = item.trap_of;
    if (originId === undefined) return;
    const path = `items[${i}].trap_of`;
    const origin = originOf(originId);
    if (origin === undefined) {
      errors.push({ path, message: `a origem ${originId} não existe no arquivo nem no banco` });
      return;
    }
    if (origin.archived) {
      errors.push({
        path,
        message: `a origem ${originId} está arquivada (origem arquivada): ligue a armadilha a um exercício ativo`,
      });
    } else if (origin.skillId !== item.skill_id) {
      errors.push({
        path,
        message: `a origem ${originId} é de outro Ofício: a armadilha fica no Ofício do exercício dela`,
      });
    } else if (!isExercise(origin)) {
      errors.push({
        path,
        message: `a origem ${originId} é ${origin.kind === 'cartao' ? 'um cartão' : 'uma Explicação'}: armadilha só vale para exercício (múltipla escolha ou aberta, menos a Explicação)`,
      });
    }
    const active = activeByOrigin.get(originId) ?? 0;
    if (active > TRAPS_PER_EXERCISE && !reportedMax.has(originId)) {
      reportedMax.add(originId);
      errors.push({
        path,
        message: `o exercício ${originId} ficaria com ${active} armadilhas ativas; o máximo é ${TRAPS_PER_EXERCISE}`,
      });
    }
  });

  // A origem que já tem armadilha no banco (arquivada ou não) continua exercício: o banco
  // recusaria a mudança, e as tentativas nas armadilhas perderiam a origem.
  const withTraps = new Set(state.traps.map((trap) => trap.trapOf));
  file.items.forEach((item, i) => {
    if (!withTraps.has(item.id)) return;
    if (isExercise({ kind: item.kind, dimension: item.dimension ?? null })) return;
    errors.push({
      path: `items[${i}].${item.kind === 'cartao' ? 'kind' : 'dimension'}`,
      message:
        'o item tem armadilha no banco e não pode virar cartão nem Explicação; crie outro item, com ID novo',
    });
  });

  return errors;
}

function checkAgainstDatabase(file: ContentFile, state: ImportState): CheckIssue[] {
  const errors: CheckIssue[] = [];
  const fileSkills = new Map(file.skills.map((skill) => [skill.id, skill]));
  const nameOf = (skillId: string) =>
    fileSkills.get(skillId)?.name ?? state.skills.get(skillId)?.name ?? skillId;

  // 21: o nome da matéria é único no banco.
  if (state.subjectByName !== undefined && state.subjectByName.id !== file.subject.id) {
    errors.push({
      path: 'subject.name',
      message: `já existe outra matéria chamada "${file.subject.name}" (ID ${state.subjectByName.id}); use esse ID para acrescentar Ofícios a ela`,
    });
  }

  // 14 e 15: o curso. O nome é único, e a matéria não troca de curso em silêncio.
  if (file.program !== undefined) {
    if (state.programByName !== undefined && state.programByName.id !== file.program.id) {
      errors.push({
        path: 'program.name',
        message: `já existe outro curso chamado "${file.program.name}" (ID ${state.programByName.id}); use esse ID para ligar a matéria a ele`,
      });
    }
    const currentProgram = state.subjectById?.programId;
    if (
      currentProgram !== undefined &&
      currentProgram !== null &&
      currentProgram !== file.program.id
    ) {
      errors.push({
        path: 'program.id',
        message: `a matéria "${file.subject.name}" já está ligada a outro curso (ID ${currentProgram}); nada muda de curso em silêncio`,
      });
    }
  }

  // Ofícios da matéria que o arquivo não traz: ficam como estão e guardam seus nomes.
  const untouchedNames = new Map(
    [...state.skills.values()]
      .filter((skill) => skill.subjectId === file.subject.id && !fileSkills.has(skill.id))
      .map((skill) => [skill.name, skill.id]),
  );

  file.skills.forEach((skill, i) => {
    const existing = state.skills.get(skill.id);
    // 23: um Ofício não troca de matéria em silêncio.
    if (existing !== undefined && existing.subjectId !== file.subject.id) {
      errors.push({
        path: `skills[${i}].id`,
        message: `o ID já é de um Ofício de outra matéria ("${existing.name}")`,
      });
    }
    // 22: o nome é único dentro da matéria.
    const sameName = untouchedNames.get(skill.name);
    if (sameName !== undefined) {
      errors.push({
        path: `skills[${i}].name`,
        message: `a matéria já tem outro Ofício chamado "${skill.name}" (ID ${sameName})`,
      });
    }

    skill.prereqs.forEach((prereqId, j) => {
      const inFile = fileSkills.get(prereqId);
      const inDb = state.skills.get(prereqId);
      // 3: o pré-requisito existe no arquivo ou no banco.
      if (inFile === undefined && inDb === undefined) {
        errors.push({
          path: `skills[${i}].prereqs[${j}]`,
          message: `Ofício ${prereqId} não existe no arquivo nem no banco`,
        });
        return;
      }
      // 5: `depth` só conta entre Ofícios da mesma matéria (D-053). O Ofício que
      // aponta para si é um ciclo, tratado abaixo.
      if (prereqId === skill.id) return;
      const sameSubject = inFile !== undefined || inDb?.subjectId === file.subject.id;
      const prereqDepth = inFile?.depth ?? inDb?.depth;
      if (sameSubject && prereqDepth !== undefined && skill.depth <= prereqDepth) {
        errors.push({
          path: `skills[${i}].depth`,
          message: `depth ${skill.depth} precisa ser maior que o do pré-requisito "${nameOf(prereqId)}" (depth ${prereqDepth})`,
        });
      }
    });

    // 13: o material citado por ID existe (o citado por nome é criado se faltar).
    const sourceId = skill.source?.material_id;
    if (sourceId !== undefined && !state.materialIds.has(sourceId)) {
      errors.push({
        path: `skills[${i}].source.material_id`,
        message: `material ${sourceId} não existe no banco`,
      });
    }
    skill.study?.recommendations?.forEach((recommendation, j) => {
      const recommendedId = recommendation.material_id;
      if (recommendedId !== undefined && !state.materialIds.has(recommendedId)) {
        errors.push({
          path: `skills[${i}].study.recommendations[${j}].material_id`,
          message: `material ${recommendedId} não existe no banco`,
        });
      }
    });
  });

  file.items.forEach((item, i) => {
    // 24: um item não troca de Ofício em silêncio.
    const owner = state.itemOwners.get(item.id);
    if (owner !== undefined && owner !== item.skill_id) {
      errors.push({
        path: `items[${i}].id`,
        message: `o ID já é de um item de outro Ofício (${owner})`,
      });
    }
    // 26: item já respondido não muda de tipo nem de papel nas provas.
    const exam = state.itemExams.get(item.id);
    if (exam?.answered === true) {
      for (const field of changedExamFields(item, exam)) {
        errors.push({
          path: `items[${i}].${field}`,
          message: `o item já foi respondido, e mudar "${field}" alteraria o histórico; crie outro item, com ID novo`,
        });
      }
    }
    // 25: o Ofício do item existe no arquivo ou no banco.
    if (!fileSkills.has(item.skill_id) && !state.skills.has(item.skill_id)) {
      errors.push({
        path: `items[${i}].skill_id`,
        message: `Ofício ${item.skill_id} não existe no arquivo nem no banco`,
      });
    }
    const itemMaterialId = item.source?.material_id;
    if (itemMaterialId !== undefined && !state.materialIds.has(itemMaterialId)) {
      errors.push({
        path: `items[${i}].source.material_id`,
        message: `material ${itemMaterialId} não existe no banco`,
      });
    }
  });

  // 4: ciclo. As arestas dos Ofícios do arquivo substituem as do banco.
  const graph = new Map<string, string[]>();
  const addEdge = (from: string, to: string) => {
    const targets = graph.get(from);
    if (targets === undefined) graph.set(from, [to]);
    else targets.push(to);
  };
  for (const edge of state.edges) {
    if (!fileSkills.has(edge.skillId)) addEdge(edge.skillId, edge.prereqId);
  }
  for (const skill of file.skills) {
    for (const prereqId of skill.prereqs) addEdge(skill.id, prereqId);
  }
  for (const cycle of findCycles(graph)) {
    // Um ciclo só nasce de aresta do arquivo: sem Ofício dele dentro, não é culpa dele.
    const index = file.skills.findIndex((skill) => cycle.includes(skill.id));
    if (index < 0) continue;
    const names = [
      ...file.skills.filter((skill) => cycle.includes(skill.id)).map((skill) => skill.name),
      ...cycle.filter((skillId) => !fileSkills.has(skillId)).map(nameOf),
    ];
    errors.push({
      path: `skills[${index}].prereqs`,
      message:
        cycle.length === 1
          ? `o Ofício "${nameOf(cycle[0] ?? '')}" é pré-requisito dele mesmo`
          : `ciclo no grafo de pré-requisitos entre os Ofícios ${names.map((name) => `"${name}"`).join(', ')}`,
    });
  }

  return errors;
}

// Nomes de material que só diferem em maiúsculas viram entradas separadas (o
// UNIQUE diferencia, D-056): avisa, sem normalizar. Vale para os nomes do
// arquivo e para os materiais que já estão no banco.
function caseCollisionWarnings(file: ContentFile, state: ImportState): CheckIssue[] {
  const groups = new Map<string, Set<string>>();
  for (const name of [...citedMaterials(file).names, ...state.materialKeys]) {
    const key = name.toLowerCase();
    groups.set(key, (groups.get(key) ?? new Set<string>()).add(name));
  }
  return [...groups.values()]
    .filter((names) => names.size > 1)
    .map((names) => ({
      path: '',
      message: `materiais cujo nome só difere em maiúsculas viram entradas separadas: ${[...names]
        // Ordem por código de caractere (maiúscula antes de minúscula), igual em
        // qualquer máquina; `localeCompare` dependeria do idioma do sistema.
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
        .map((name) => `"${name}"`)
        .join(' e ')}`,
    }));
}

export function validateContent(file: ContentFile, state: ImportState): CheckResult {
  const existing: ExistingContext = {
    items: state.items,
    skills: [...state.skills.values()].map((skill) => ({
      id: skill.id,
      not_applicable: skill.notApplicable,
    })),
  };
  const base = checkContentFile(file, existing);
  const warnings = [...base.warnings];

  // O banco não tem coluna para `tags` (docs/04): o campo é aceito e descartado.
  const withTags = file.items.filter((item) => item.tags !== undefined).length;
  if (withTags > 0) {
    warnings.push({
      path: 'items',
      message: `${withTags} ${withTags === 1 ? 'item com "tags"' : 'itens com "tags"'}: o campo não é gravado (o banco não tem coluna para ele)`,
    });
  }

  warnings.push(...caseCollisionWarnings(file, state));

  return {
    errors: [...base.errors, ...checkAgainstDatabase(file, state), ...checkTraps(file, state)],
    warnings,
  };
}

// Lê o banco e confere o arquivo, de conteúdo ou de notas, sem gravar nada.
export async function validateImportFile(db: Db, file: ParsedImportFile): Promise<CheckResult> {
  if (file.type === 'notas_explicacao') {
    return validateGrades(file.data, await loadGradesState(db, file.data));
  }
  return validateContent(file.data, await loadImportState(db, file.data));
}
