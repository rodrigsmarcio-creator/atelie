import type { Client } from '@libsql/client';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { baseRows, insertRow, openMigratedDb, type Row, type TableName } from './test-db';

// Regras das tabelas conferidas contra o banco da migration 0000 (ATL-72;
// D-057, D-061 a D-063). Cada caso errado quebra uma regra só, e a recusa
// tem de trazer o nome dela: assim se sabe que foi a regra certa que barrou.

let db: Client;

// Todo teste começa com curso, matéria e um Ofício.
beforeEach(async () => {
  db = await openMigratedDb();
  await insertRow(db, 'programs', baseRows.programs);
  await insertRow(db, 'subjects', baseRows.subjects);
  await insertRow(db, 'skills', baseRows.skills);
});

afterEach(() => db.close());

async function count(table: TableName) {
  const { rows } = await db.execute(`SELECT count(*) AS n FROM "${table}"`);
  return Number(rows[0]?.['n']);
}

async function expectCheckRefused(table: TableName, row: Row, rule: string) {
  await expect(insertRow(db, table, row)).rejects.toThrow(`CHECK constraint failed: ${rule}`);
}

const OPTIONS = '["a","b","c","d"]';
const RUBRIC =
  '{"correcao":"c","justificativa":"j","coerencia":"c","aplicacao":"a","limitacoes":"l"}';
const OPEN: Row = { kind: 'aberta', options_json: null };
const EXPLICACAO: Row = {
  ...OPEN,
  dimension: 'explicacao',
  followup: 'Pergunta complementar de teste?',
  rubric_json: RUBRIC,
};

describe('items: marcações das provas (D-057)', () => {
  // A base de items é o exercício geral de múltipla escolha.
  const valid: [string, Row][] = [
    ['ME geral', {}],
    ['cartão dissertativo', { kind: 'cartao', options_json: null }],
    ['cartão de alternativas', { kind: 'cartao', options_json: OPTIONS }],
    ['conceitual com evidência', { ...OPEN, dimension: 'conceitual', evidence: 'reconhecimento' }],
    ['interpretacao em ME', { dimension: 'conceitual', evidence: 'interpretacao' }],
    ['fluência com tempo', { dimension: 'fluencia', expected_seconds: 60 }],
    ['problemas com categoria', { ...OPEN, dimension: 'problemas', category: 'rotineira' }],
    ['explicação aberta com followup e rubrica', EXPLICACAO],
  ];

  test.each(valid)('grava: %s', async (_, change) => {
    await insertRow(db, 'items', { ...baseRows.items, ...change });
    expect(await count('items')).toBe(1);
  });

  const refused: [string, Row, string][] = [
    ['ME sem alternativas', { options_json: null }, 'items_options_json_by_kind'],
    ['aberta com alternativas', { kind: 'aberta' }, 'items_options_json_by_kind'],
    ['3 alternativas', { options_json: '["a","b","c"]' }, 'items_options_json_shape'],
    [
      'cartão com dimensão',
      { kind: 'cartao', dimension: 'fluencia' },
      'items_dimension_not_cartao',
    ],
    ['conceitual sem evidência', { dimension: 'conceitual' }, 'items_evidence_iff_conceitual'],
    ['evidência sem conceitual', { evidence: 'reconhecimento' }, 'items_evidence_iff_conceitual'],
    [
      'interpretacao fora de ME',
      { ...OPEN, dimension: 'conceitual', evidence: 'interpretacao' },
      'items_interpretacao_only_me',
    ],
    ['problemas sem categoria', { dimension: 'problemas' }, 'items_category_iff_problemas'],
    ['tempo fora de fluência', { expected_seconds: 60 }, 'items_expected_seconds_fluencia'],
    [
      'tempo igual a 0',
      { dimension: 'fluencia', expected_seconds: 0 },
      'items_expected_seconds_fluencia',
    ],
    ['explicação sem rubrica', { ...EXPLICACAO, rubric_json: null }, 'items_rubric_iff_explicacao'],
    [
      'explicação fora de aberta',
      { ...EXPLICACAO, kind: 'multipla_escolha', options_json: OPTIONS },
      'items_explicacao_only_aberta',
    ],
    [
      'followup fora de explicação',
      { followup: 'Pergunta complementar de teste?' },
      'items_followup_iff_explicacao',
    ],
  ];

  test.each(refused)('recusa: %s', async (_, change, rule) => {
    await expectCheckRefused('items', { ...baseRows.items, ...change }, rule);
  });
});

describe('items e skills: regras óbvias (D-061)', () => {
  test('explanation curta é recusada', async () => {
    await expectCheckRefused(
      'items',
      { ...baseRows.items, explanation: 'curta' },
      'items_explanation_min',
    );
  });

  test.each([0, 4])('difficulty %i fica fora de 1 a 3', async (difficulty) => {
    await expectCheckRefused('items', { ...baseRows.items, difficulty }, 'items_difficulty_range');
  });

  test('reviewed_by_user só aceita 0 ou 1, no item e no Ofício', async () => {
    await expectCheckRefused(
      'items',
      { ...baseRows.items, reviewed_by_user: 2 },
      'items_reviewed_by_user_bool',
    );
    await expectCheckRefused(
      'skills',
      { ...baseRows.skills, id: 'skill-2', name: 'Segundo Ofício', reviewed_by_user: 2 },
      'skills_reviewed_by_user_bool',
    );
  });

  test('o Ofício não é pré-requisito de si mesmo', async () => {
    await expectCheckRefused(
      'skill_prereqs',
      { skill_id: 'skill-1', prereq_id: 'skill-1', created_at: baseRows.skills.created_at },
      'skill_prereqs_not_self',
    );
  });

  // O banco só confere que é JSON; quais valores entram na lista é o Zod (D-057).
  test('not_applicable_json que não é JSON é recusado', async () => {
    await expectCheckRefused(
      'skills',
      { ...baseRows.skills, id: 'skill-2', name: 'Segundo Ofício', not_applicable_json: 'abc' },
      'skills_not_applicable_json_valid',
    );
  });
});

// O SQLite não diz qual FK barrou, só que uma barrou.
const FK_FAILED = 'FOREIGN KEY constraint failed';

async function remove(table: TableName, id: string) {
  await db.execute({ sql: `DELETE FROM "${table}" WHERE id = ?`, args: [id] });
}

// Item e tentativa da base, para os casos que precisam de histórico.
async function insertItemAndLog() {
  await insertRow(db, 'items', baseRows.items);
  await insertRow(db, 'review_logs', baseRows.review_logs);
}

describe('chaves estrangeiras e provas', () => {
  test('item apontando para Ofício que não existe é recusado', async () => {
    await expect(
      insertRow(db, 'items', { ...baseRows.items, skill_id: 'skill-inexistente' }),
    ).rejects.toThrow(FK_FAILED);
  });

  test('proofs.kind fora das 5 dimensões é recusado', async () => {
    await insertItemAndLog();
    await expectCheckRefused('proofs', { ...baseRows.proofs, kind: 'dominio' }, 'proofs_kind_enum');
  });

  test('uma nota da Jane só por tentativa (D-057)', async () => {
    await insertItemAndLog();
    await insertRow(db, 'imports', baseRows.imports);
    await insertRow(db, 'explanation_grades', baseRows.explanation_grades);
    await expect(
      insertRow(db, 'explanation_grades', { ...baseRows.explanation_grades, id: 'grade-2' }),
    ).rejects.toThrow('UNIQUE constraint failed: explanation_grades.review_log_id');
  });
});

describe('items: armadilhas (D-113, D-124)', () => {
  // A origem é o exercício geral da base (`item-1`); a armadilha é um cartão de alternativas
  // em que a certa é a 0 e a 2 engana.
  const trap: Row = {
    ...baseRows.items,
    id: 'trap-1',
    kind: 'cartao',
    answer: '0',
    trap_of: 'item-1',
    trap_lure: 2,
  };
  const OTHER_SKILL: Row = { ...baseRows.skills, id: 'skill-2', name: 'Segundo Ofício' };
  const ORIGIN_RULE = 'items_trap_origin';
  const LOCKED_RULE = 'items_trap_origin_locked';

  async function insertOrigin(change: Row = {}) {
    await insertRow(db, 'items', { ...baseRows.items, ...change });
  }

  async function update(id: string, change: Row) {
    const columns = Object.keys(change);
    await db.execute({
      sql: `UPDATE items SET ${columns.map((c) => `"${c}" = ?`).join(', ')} WHERE id = ?`,
      args: [...Object.values(change), id],
    });
  }

  test.each<[string, Row]>([
    ['ME geral', {}],
    ['ME de fluência', { dimension: 'fluencia' }],
    ['aberta de problemas', { ...OPEN, dimension: 'problemas', category: 'rotineira' }],
  ])('grava a armadilha de um exercício: %s', async (_, origin) => {
    await insertOrigin(origin);
    await insertRow(db, 'items', trap);
    expect(await count('items')).toBe(2);
  });

  const refused: [string, Row, string][] = [
    ['armadilha que é ME', { kind: 'multipla_escolha' }, 'items_trap_only_choice_card'],
    ['armadilha em cartão dissertativo', { options_json: null }, 'items_trap_only_choice_card'],
    ['trap_lure sem trap_of', { trap_of: null }, 'items_trap_lure_iff_trap_of'],
    ['trap_of sem trap_lure', { trap_lure: null }, 'items_trap_lure_iff_trap_of'],
    ['trap_lure fora de 0 a 3', { trap_lure: 4 }, 'items_trap_lure_range'],
    ['trap_lure igual à certa', { trap_lure: 0 }, 'items_trap_lure_range'],
  ];

  test.each(refused)('recusa %s', async (_, change, rule) => {
    await insertOrigin();
    await expectCheckRefused('items', { ...trap, ...change }, rule);
  });

  test('a armadilha não pode apontar para ela mesma', async () => {
    await expect(insertRow(db, 'items', { ...trap, trap_of: 'trap-1' })).rejects.toThrow(
      ORIGIN_RULE,
    );
  });

  test('a origem tem de existir', async () => {
    await expect(insertRow(db, 'items', trap)).rejects.toThrow(FK_FAILED);
  });

  test.each<[string, () => Promise<void>, Row]>([
    [
      'de outro Ofício',
      async () => {
        await insertRow(db, 'skills', OTHER_SKILL);
        await insertOrigin({ skill_id: 'skill-2' });
      },
      {},
    ],
    ['de um cartão', () => insertOrigin({ kind: 'cartao' }), {}],
    ['de uma Explicação', () => insertOrigin(EXPLICACAO), {}],
    [
      'de outra armadilha',
      async () => {
        await insertOrigin();
        await insertRow(db, 'items', trap);
      },
      { id: 'trap-2', trap_of: 'trap-1' },
    ],
  ])('o gatilho recusa a armadilha %s', async (_, arrange, change) => {
    await arrange();
    await expect(insertRow(db, 'items', { ...trap, ...change })).rejects.toThrow(ORIGIN_RULE);
  });

  test('o upsert da importação passa pelo gatilho quando a origem é válida', async () => {
    await insertOrigin();
    await insertRow(db, 'items', trap);
    await db.execute({
      sql: `INSERT INTO items (id, skill_id, kind, prompt, options_json, answer, explanation, origin,
              created_at, updated_at, trap_of, trap_lure)
            SELECT id, skill_id, kind, 'Outro enunciado', options_json, answer, explanation, origin,
              created_at, updated_at, trap_of, 3 FROM items WHERE id = 'trap-1'
            ON CONFLICT (id) DO UPDATE SET prompt = excluded.prompt, trap_lure = excluded.trap_lure,
              trap_of = excluded.trap_of, skill_id = excluded.skill_id`,
      args: [],
    });
    const { rows } = await db.execute("SELECT prompt, trap_lure FROM items WHERE id = 'trap-1'");
    expect(rows[0]).toMatchObject({ prompt: 'Outro enunciado', trap_lure: 3 });
  });

  test('mudar a armadilha de origem ou de Ofício passa pelo mesmo gatilho', async () => {
    await insertRow(db, 'skills', OTHER_SKILL);
    await insertOrigin();
    await insertOrigin({ id: 'item-2', skill_id: 'skill-2' });
    await insertRow(db, 'items', trap);
    await expect(update('trap-1', { trap_of: 'item-2' })).rejects.toThrow(ORIGIN_RULE);
    await expect(update('trap-1', { skill_id: 'skill-2' })).rejects.toThrow(ORIGIN_RULE);
  });

  test.each<[string, Row]>([
    ['vira cartão', { kind: 'cartao' }],
    ['vira Explicação', EXPLICACAO],
    ['muda de Ofício', { skill_id: 'skill-2' }],
  ])('a origem com armadilha não %s', async (_, change) => {
    await insertRow(db, 'skills', OTHER_SKILL);
    await insertOrigin();
    await insertRow(db, 'items', trap);
    await expect(update('item-1', change)).rejects.toThrow(LOCKED_RULE);
  });

  test('a origem sem armadilha, e a que só muda de dimensão, podem mudar', async () => {
    await insertOrigin();
    await insertOrigin({ id: 'item-2' });
    await insertRow(db, 'items', trap);
    await update('item-2', { kind: 'cartao' });
    await update('item-1', { dimension: 'fluencia' });
    const { rows } = await db.execute('SELECT id, kind, dimension FROM items ORDER BY id');
    expect(rows.map((row) => [row['id'], row['kind'], row['dimension']])).toEqual([
      ['item-1', 'multipla_escolha', 'fluencia'],
      ['item-2', 'cartao', null],
      ['trap-1', 'cartao', null],
    ]);
  });

  test('apagar a origem apaga as armadilhas dela', async () => {
    await insertOrigin();
    await insertRow(db, 'items', trap);
    await remove('items', 'item-1');
    expect(await count('items')).toBe(0);
  });

  test('os três gatilhos existem no banco', async () => {
    const { rows } = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'items' ORDER BY name",
    );
    expect(rows.map((row) => row['name'])).toEqual([
      'items_trap_origin_insert',
      'items_trap_origin_locked',
      'items_trap_origin_update',
    ]);
  });
});

describe('review_logs: prática livre (D-151)', () => {
  test('free_practice só aceita 0 ou 1, e vale 0 quando não vem', async () => {
    await insertRow(db, 'items', baseRows.items);
    await expectCheckRefused(
      'review_logs',
      { ...baseRows.review_logs, free_practice: 2 },
      'review_logs_free_practice_bool',
    );
    await insertRow(db, 'review_logs', baseRows.review_logs);
    const { rows } = await db.execute('SELECT free_practice FROM review_logs');
    expect(rows.map((row) => row['free_practice'])).toEqual([0]);
  });
});

describe('review_logs: hora de abertura (D-116, D-125)', () => {
  // Aberta às 23h50 de 05/01 em São Paulo e enviada às 00h05.
  const OPENED = '2026-01-06T02:50:00.000Z';
  const opening: Row = { ...baseRows.item_openings, opened_at: OPENED };
  const log: Row = {
    ...baseRows.review_logs,
    reviewed_at: '2026-01-06T03:05:00.000Z',
    opening_id: 'opening-1',
    opened_at: OPENED,
  };
  const MATCH_RULE = 'review_logs_opening_match';

  beforeEach(async () => {
    await insertRow(db, 'items', baseRows.items);
    await insertRow(db, 'items', { ...baseRows.items, id: 'item-2' });
    await insertRow(db, 'item_openings', opening);
  });

  test('grava a tentativa com a abertura do mesmo item e a mesma hora', async () => {
    await insertRow(db, 'review_logs', log);
    const { rows } = await db.execute('SELECT opening_id, opened_at, reviewed_at FROM review_logs');
    expect(rows[0]).toMatchObject({
      opening_id: 'opening-1',
      opened_at: OPENED,
      reviewed_at: '2026-01-06T03:05:00.000Z',
    });
  });

  test('sem abertura grava como sempre', async () => {
    await insertRow(db, 'review_logs', baseRows.review_logs);
    expect(await count('review_logs')).toBe(1);
  });

  test('abertura depois do envio é recusada', async () => {
    await expectCheckRefused(
      'review_logs',
      { ...log, reviewed_at: '2026-01-06T02:49:59.999Z' },
      'review_logs_opened_before_review',
    );
  });

  test('opened_at sem opening_id é recusado', async () => {
    await expectCheckRefused(
      'review_logs',
      { ...log, opening_id: null },
      'review_logs_opening_pair',
    );
  });

  // O gatilho roda antes da chave estrangeira e dos CHECKs: é ele que recusa estes casos.
  test.each<[string, Row]>([
    ['opening_id sem opened_at', { opened_at: null }],
    ['abertura que não existe', { opening_id: 'opening-x' }],
    ['abertura de outro item', { item_id: 'item-2' }],
    ['hora diferente da registrada', { opened_at: '2026-01-06T02:49:00.000Z' }],
  ])('%s é recusada pelo gatilho', async (_, change) => {
    await expect(insertRow(db, 'review_logs', { ...log, ...change })).rejects.toThrow(MATCH_RULE);
    expect(await count('review_logs')).toBe(0);
  });

  test('a mesma abertura não serve a duas tentativas', async () => {
    await insertRow(db, 'review_logs', log);
    await expect(insertRow(db, 'review_logs', { ...log, id: 'log-2' })).rejects.toThrow(
      'UNIQUE constraint failed: review_logs.opening_id',
    );
  });

  test('abertura de item que não existe é recusada', async () => {
    await expect(
      insertRow(db, 'item_openings', { ...opening, id: 'opening-2', item_id: 'item-x' }),
    ).rejects.toThrow(FK_FAILED);
  });

  test('apagar item aberto é recusado (RESTRICT)', async () => {
    await expect(remove('items', 'item-1')).rejects.toThrow(FK_FAILED);
  });

  test('o gatilho existe no banco', async () => {
    const { rows } = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'review_logs'",
    );
    expect(rows.map((row) => row['name'])).toEqual([MATCH_RULE]);
  });
});

describe('curso, matéria e materiais (D-056, D-063)', () => {
  test('matéria grava com e sem curso', async () => {
    await insertRow(db, 'subjects', {
      ...baseRows.subjects,
      id: 'subject-2',
      name: 'Matéria sem curso',
      program_id: null,
    });
    expect(await count('subjects')).toBe(2);
  });

  test('apagar um curso que tem matéria é recusado (RESTRICT)', async () => {
    await expect(remove('programs', 'program-1')).rejects.toThrow(FK_FAILED);
    expect(await count('programs')).toBe(1);
  });

  test('dois materiais com o mesmo path são recusados', async () => {
    await insertRow(db, 'materials', baseRows.materials);
    await expect(
      insertRow(db, 'materials', { ...baseRows.materials, id: 'material-2', title: 'Outro' }),
    ).rejects.toThrow('UNIQUE constraint failed: materials.path');
  });

  test('dois materiais com a mesma url são recusados', async () => {
    const link: Row = {
      ...baseRows.materials,
      kind: 'link',
      path: null,
      url: 'https://example.com/aula',
    };
    await insertRow(db, 'materials', link);
    await expect(insertRow(db, 'materials', { ...link, id: 'material-2' })).rejects.toThrow(
      'UNIQUE constraint failed: materials.url',
    );
  });

  test('dois materiais sem path são aceitos', async () => {
    const book: Row = { ...baseRows.materials, kind: 'livro', path: null };
    await insertRow(db, 'materials', book);
    await insertRow(db, 'materials', { ...book, id: 'material-2', title: 'Outro livro' });
    expect(await count('materials')).toBe(2);
  });

  test('path só em pdf e markdown', async () => {
    await expectCheckRefused(
      'materials',
      { ...baseRows.materials, kind: 'livro', path: 'livro.pdf' },
      'materials_path_by_kind',
    );
  });
});

describe('o que acontece ao apagar (D-061 a D-063)', () => {
  test('apagar matéria com Ofício é recusado (RESTRICT)', async () => {
    await expect(remove('subjects', 'subject-1')).rejects.toThrow(FK_FAILED);
    expect(await count('skills')).toBe(1);
  });

  test('apagar um Ofício sem tentativa leva os itens dele (CASCADE)', async () => {
    await insertRow(db, 'items', baseRows.items);
    await remove('skills', 'skill-1');
    expect(await count('items')).toBe(0);
  });

  test('apagar um Ofício com tentativa é recusado: o histórico segura (RESTRICT)', async () => {
    await insertItemAndLog();
    await expect(remove('skills', 'skill-1')).rejects.toThrow(FK_FAILED);
    expect(await count('items')).toBe(1);
    expect(await count('review_logs')).toBe(1);
  });

  test('apagar um material deixa Ofício e item sem fonte e desfaz o vínculo', async () => {
    await insertRow(db, 'materials', baseRows.materials);
    await insertRow(db, 'material_skills', baseRows.material_skills);
    await db.execute("UPDATE skills SET source_material_id = 'material-1'");
    await insertRow(db, 'items', { ...baseRows.items, source_material_id: 'material-1' });

    await remove('materials', 'material-1');

    expect(await count('material_skills')).toBe(0);
    const { rows } = await db.execute(
      'SELECT (SELECT source_material_id FROM skills) AS skill, (SELECT source_material_id FROM items) AS item',
    );
    expect(rows[0]).toMatchObject({ skill: null, item: null });
  });
});

describe('planos e importações (D-063)', () => {
  beforeEach(async () => {
    await insertRow(db, 'plans', baseRows.plans);
  });

  test('bloco pulado é uma linha sem Ofício', async () => {
    await insertRow(db, 'plan_items', baseRows.plan_items);
    await insertRow(db, 'plan_items', {
      ...baseRows.plan_items,
      id: 'plan-item-2',
      position: 1,
      skill_id: null,
      skipped: 1,
    });
    expect(await count('plan_items')).toBe(2);
    await expectCheckRefused(
      'plan_items',
      { ...baseRows.plan_items, id: 'plan-item-3', position: 2, skill_id: null },
      'plan_items_skill_iff_not_skipped',
    );
  });

  test('o tipo do item do plano acompanha o número do bloco', async () => {
    await expectCheckRefused(
      'plan_items',
      { ...baseRows.plan_items, block: 2 },
      'plan_items_kind_by_block',
    );
  });

  test('importação de conteúdo não grava notas', async () => {
    await expectCheckRefused(
      'imports',
      { ...baseRows.imports, kind: 'conteudo' },
      'imports_counts_by_kind',
    );
  });
});
