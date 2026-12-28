import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { plural } from '@atelie/core';
import { and, asc, inArray, isNull } from 'drizzle-orm';
import type { Db } from './client';
import { ITEMS_PER_SKILL } from './import/check';
import {
  exportPendingExplanations,
  IMPORTS_DIR,
  reportNothing,
  userDay,
  type ImportsCliIo,
} from './imports-cli';
import {
  getJaneRequests,
  groupBySubject,
  type ContentRequest,
  type JaneRequests,
} from './queries/jane-requests';
import { messageOf, openFromEnv } from './rebuild-memory';
import { items, subjects } from './schema';

// `pnpm jane:pending` (docs/09-schema-importacao.md, "Pedido pelo Duet"; D-135, D-137): mostra o
// que pedir à Jane (os avisos da D-134 e o texto único para colar no Duet) e grava em `imports/` o
// que ela precisa para gerar. Só lê o banco. Os arquivos levam enunciados e o texto do Márcio,
// por isso ficam fora do Git.

// O que o arquivo de conteúdo repete da matéria (`subject` é obrigatório nele).
const subjectFields = async (db: Db, ids: string[]) =>
  db
    .select({
      id: subjects.id,
      name: subjects.name,
      short_name: subjects.shortName,
      color: subjects.color,
      icon: subjects.icon,
      weight: subjects.weight,
      exam_at: subjects.examAt,
    })
    .from(subjects)
    .where(inArray(subjects.id, ids));

// Os itens ativos de cada Ofício, como o limite da importação conta (sem armadilha).
const activeItems = async (db: Db, skillIds: string[]) =>
  db
    .select({
      skillId: items.skillId,
      id: items.id,
      dimension: items.dimension,
      category: items.category,
      prompt: items.prompt,
    })
    .from(items)
    .where(and(inArray(items.skillId, skillIds), isNull(items.archivedAt), isNull(items.trapOf)))
    .orderBy(asc(items.id));

/**
 * O arquivo de pendências: um grupo por arquivo de conteúdo a gerar, com até `SKILLS_PER_FILE`
 * Ofícios da mesma matéria (D-131, D-137), na ordem dos avisos; por Ofício, o que falta.
 */
async function pendingContent(db: Db, requests: readonly ContentRequest[], now: string) {
  const skillIds = requests.map(({ skillId }) => skillId);
  const subjectIds = [...new Set(requests.map(({ subjectId }) => subjectId))];
  const [subjectRows, itemRows] = await Promise.all([
    subjectFields(db, subjectIds),
    activeItems(db, skillIds),
  ]);
  const skillEntry = ({ skillId, skillName, waiting, needs }: ContentRequest) => {
    const own = itemRows.filter((item) => item.skillId === skillId);
    return {
      skill_id: skillId,
      skill_name: skillName,
      waiting,
      items: own.length,
      max_items: ITEMS_PER_SKILL.max,
      missing: needs.map(({ dimension, cause, lacking, reason }) => ({
        dimension,
        cause,
        ...(lacking === null ? {} : { lacking }),
        reason,
        // Para a Jane não repetir o que já existe. A Autonomia não tem itens dela: sai vazio.
        existing: own
          .filter((item) => item.dimension === dimension)
          .map(({ id, prompt, category }) =>
            category === null ? { id, prompt } : { id, prompt, category },
          ),
      })),
    };
  };
  return {
    version: 2,
    type: 'conteudo_pendente',
    exported_at: now,
    files: groupBySubject(requests).map((group) => {
      const row = subjectRows.find(({ id }) => id === group[0].subjectId);
      // `null` não passa no arquivo de conteúdo: campo vazio sai.
      const subject = Object.fromEntries(
        Object.entries(row ?? { id: group[0].subjectId }).filter(([, value]) => value !== null),
      );
      return { subject, skills: group.map(skillEntry) };
    }),
  };
}

/**
 * Grava `pendencias-jane-<dia>.json` em `dir` com os Ofícios que precisam de conteúdo, ou avisa
 * que não há nenhum.
 */
export async function exportPendingContent(
  db: Db,
  now: string,
  dir: string,
  requests: readonly ContentRequest[],
  out: (line: string) => void,
): Promise<void> {
  const path = join(dir, `pendencias-jane-${await userDay(db, now)}.json`);
  if (requests.length === 0) {
    reportNothing(path, 'Nenhum Ofício precisa de conteúdo.', out);
    return;
  }
  const file = await pendingContent(db, requests, now);
  await writeFile(path, `${JSON.stringify(file, null, 2)}\n`);
  const waiting = requests.filter((request) => request.waiting).length;
  out(
    `Ofícios que precisam de conteúdo: ${requests.length} (${waiting} aguardando), em ${plural(file.files.length, 'arquivo', 'arquivos')} de conteúdo. Arquivo: ${path}`,
  );
}

/** Os avisos e o texto para colar no Duet, como o Painel os mostra. */
function printRequests({ requests, prompt }: JaneRequests, out: (line: string) => void): void {
  if (prompt === null) {
    out('Nada a pedir à Jane agora.');
    return;
  }
  out(['O que pedir à Jane:', ...requests.map(({ text }) => `- ${text}`)].join('\n'));
  out(`Para colar no Duet:\n${prompt}`);
}

// Devolve o código de saída: 0 deu certo (ou não havia pendências), 1 falhou, 2 uso errado.
export async function runJanePendingCli(
  args: readonly string[],
  io: ImportsCliIo,
): Promise<number> {
  if (args.length > 0) {
    io.err('Uso: pnpm jane:pending   (sem opções; grava em imports/)');
    return 2;
  }
  try {
    const { db, close } = await (io.openDb ?? (() => openFromEnv(io.env)))();
    try {
      const now = io.now();
      const dir = io.dir ?? IMPORTS_DIR;
      const janeRequests = await getJaneRequests(db, now);
      printRequests(janeRequests, io.out);
      await exportPendingExplanations(db, now, dir, io.out);
      const content = janeRequests.requests.filter((request) => request.kind === 'conteudo');
      await exportPendingContent(db, now, dir, content, io.out);
      return 0;
    } finally {
      close();
    }
  } catch (error) {
    io.err(messageOf(error));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await runJanePendingCli(process.argv.slice(2), {
    env: process.env,
    now: () => new Date().toISOString(),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
}
