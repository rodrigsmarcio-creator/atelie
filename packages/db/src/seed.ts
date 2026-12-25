import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, getTableName, is, notInArray, or } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { Db } from './client';
import { deriveMemory } from './derive-memory';
import { parseImportFile, runImport } from './import';
import { getSetting, parseTimezone, TIMEZONE_KEY } from './queries/settings';
import * as schema from './schema';
import { buildSeedHistory, contentImportedAt, seedId } from './seed-history';

// Cenário de desenvolvimento (docs/04-dados.md, "Seed"). Só acrescenta: nunca
// apaga nem altera linha. O comando (`seed-cli.ts`) fica à parte: lê variável de
// ambiente e relógio. Fora do index.ts, porque lê arquivo do repositório.

const FILES = [
  { name: 'calculo.json', importId: seedId('SEEDIMPORT', 'CAL') },
  { name: 'redes.json', importId: seedId('SEEDIMPORT', 'RED') },
];

function loadFile({ name, importId }: (typeof FILES)[number]) {
  const text = readFileSync(new URL(`../seed/${name}`, import.meta.url), 'utf8');
  const parsed = parseImportFile(JSON.parse(text));
  if (!parsed.ok) throw new Error(`${name} inválido: ${JSON.stringify(parsed.errors)}`);
  if (parsed.file.type !== 'conteudo') throw new Error(`${name} não é de conteúdo`);
  return {
    name,
    importId,
    file: parsed.file,
    data: parsed.file.data,
    hash: createHash('sha256').update(text).digest('hex'),
  };
}

type SeedFile = ReturnType<typeof loadFile>;

const TABLES = Object.values(schema).filter((value) => is(value, SQLiteTable));

async function missingTables(db: Db): Promise<boolean> {
  const result = await db.$client.execute("SELECT name FROM sqlite_master WHERE type = 'table'");
  const existing = new Set(result.rows.map((row) => row['name']));
  return TABLES.some((table) => !existing.has(getTableName(table)));
}

// Nome da primeira tabela com linha que não é do seed. `settings` não conta: é
// a configuração do app, que o seed não toca. Aqui o histórico do seed ainda não
// existe, então qualquer linha nas tabelas de histórico é de outra origem.
async function foreignTable(db: Db, files: readonly SeedFile[]): Promise<string | undefined> {
  const { subjects, skills, items, imports, skillPrereqs, settings } = schema;
  const skillIds = files.flatMap(({ data }) => data.skills.map((skill) => skill.id));
  const itemIds = files.flatMap(({ data }) => data.items.map((item) => item.id));
  const notFromSeed = new Map<SQLiteTable, ReturnType<typeof or>>([
    [
      subjects,
      notInArray(
        subjects.id,
        files.map(({ data }) => data.subject.id),
      ),
    ],
    [skills, notInArray(skills.id, skillIds)],
    [items, notInArray(items.id, itemIds)],
    [
      imports,
      notInArray(
        imports.id,
        files.map(({ importId }) => importId),
      ),
    ],
    [
      skillPrereqs,
      or(notInArray(skillPrereqs.skillId, skillIds), notInArray(skillPrereqs.prereqId, skillIds)),
    ],
  ]);
  for (const table of TABLES) {
    if (table === settings) continue;
    const rows = await db.select().from(table).where(notFromSeed.get(table)).limit(1);
    if (rows.length > 0) return getTableName(table);
  }
  return undefined;
}

export type SeedResult =
  | { status: 'criado'; attempts: number; items: number }
  | { status: 'ja_existe' }
  | { status: 'sem_tabelas' }
  | { status: 'banco_com_outros_dados'; table: string };

// `reference` é o "agora" do cenário, em ISO 8601 UTC: o comando passa a hora
// atual; o fixture do core, uma data fixa.
export async function seedDatabase(db: Db, reference: string): Promise<SeedResult> {
  if (await missingTables(db)) return { status: 'sem_tabelas' };

  const files = FILES.map(loadFile);
  const items = files.flatMap(({ data }) => data.items);
  const history = buildSeedHistory(reference, items);

  // O histórico entra num lote só: a linha de `imports` das notas prova que ele está inteiro.
  const seeded = await db
    .select({ id: schema.imports.id })
    .from(schema.imports)
    .where(eq(schema.imports.id, history.gradesImport.id));
  if (seeded.length > 0) return { status: 'ja_existe' };

  const table = await foreignTable(db, files);
  if (table !== undefined) return { status: 'banco_com_outros_dados', table };

  for (const { name, importId, file, data, hash } of files) {
    // Matéria que já entrou numa execução que parou no meio (cada importação é tudo ou nada).
    const imported = await db
      .select({ id: schema.subjects.id })
      .from(schema.subjects)
      .where(eq(schema.subjects.id, data.subject.id));
    if (imported.length > 0) continue;
    const result = await runImport(db, file, {
      fileName: name,
      fileHash: hash,
      now: contentImportedAt(reference),
      newId: () => importId,
    });
    if (!result.ok) throw new Error(`${name} recusado: ${JSON.stringify(result.errors)}`);
  }

  // A mesma conta do `memory:rebuild`, com o mesmo fuso: rodá-lo depois não muda nada.
  const itemById = new Map(items.map((item) => [item.id, item]));
  const derived = deriveMemory({
    logs: history.reviewLogs.map((log) => {
      const item = itemById.get(log.itemId);
      if (item === undefined) throw new Error(`seed: item ${log.itemId} não está no conteúdo`);
      return {
        ...log,
        item: {
          kind: item.kind,
          dimension: item.dimension ?? null,
          evidence: item.evidence ?? null,
          category: item.category ?? null,
          expectedSeconds: item.expected_seconds ?? null,
        },
      };
    }),
    grades: history.explanationGrades.map((grade) => ({
      ...grade,
      importedAt: history.gradesImport.ranAt,
    })),
    skills: files.flatMap(({ data }) =>
      data.skills.map((skill) => ({
        id: skill.id,
        notApplicable: skill.not_applicable ?? [],
        provenKinds: [],
      })),
    ),
    timezone: parseTimezone(await getSetting(db, TIMEZONE_KEY)),
  });

  const batch: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
    db.insert(schema.reviewLogs).values(history.reviewLogs),
    db.insert(schema.memoryStates).values(derived.memoryStates),
    db.insert(schema.imports).values(history.gradesImport),
    db.insert(schema.explanationGrades).values(history.explanationGrades),
    db.insert(schema.proofs).values(derived.proofs),
  ];
  await db.batch(batch);
  return { status: 'criado', attempts: history.reviewLogs.length, items: items.length };
}
