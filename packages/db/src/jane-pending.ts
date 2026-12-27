import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, asc, inArray, isNull } from 'drizzle-orm';
import type { Db } from './client';
import { exportPendingExplanations, IMPORTS_DIR, userDay, type ExportCliIo } from './export-grades';
import { ITEMS_PER_SKILL } from './import/check';
import { getJaneRequests, type JaneRequest } from './queries/jane-requests';
import { messageOf, openFromEnv } from './rebuild-memory';
import { items, skills, subjects } from './schema';

// `pnpm jane:pending` (docs/09-schema-importacao.md, "Pedido pelo Duet"; D-135): mostra o que
// pedir à Jane (os avisos da D-134) e grava em `imports/` o que ela precisa para gerar. Só lê o
// banco. Os arquivos levam enunciados e o texto do Márcio, por isso ficam fora do Git.

type SkillRequest = JaneRequest & { kind: 'problemas' | 'fluencia'; skillId: string };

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

/** O arquivo de pendências: por matéria, os Ofícios que aguardam conteúdo e o que falta. */
async function pendingContent(db: Db, requests: readonly SkillRequest[], now: string) {
  const skillIds = [...new Set(requests.map(({ skillId }) => skillId))];
  const skillRows = await db
    .select({ id: skills.id, subjectId: skills.subjectId })
    .from(skills)
    .where(inArray(skills.id, skillIds));
  const subjectOf = new Map(skillRows.map(({ id, subjectId }) => [id, subjectId]));
  const subjectIds = [...new Set(skillRows.map(({ subjectId }) => subjectId))];
  const [subjectRows, itemRows] = await Promise.all([
    subjectFields(db, subjectIds),
    activeItems(db, skillIds),
  ]);
  const skillEntry = (skillId: string) => {
    const own = itemRows.filter((item) => item.skillId === skillId);
    const mine = requests.filter((request) => request.skillId === skillId);
    return {
      skill_id: skillId,
      skill_name: mine[0]?.skillName,
      items: own.length,
      max_items: ITEMS_PER_SKILL.max,
      missing: mine.map(({ kind, text }) => ({
        dimension: kind,
        reason: text,
        // Para a Jane não repetir o que já existe.
        existing: own
          .filter((item) => item.dimension === kind)
          .map(({ id, prompt, category }) =>
            category === null ? { id, prompt } : { id, prompt, category },
          ),
      })),
    };
  };
  return {
    version: 1,
    type: 'conteudo_pendente',
    exported_at: now,
    // Um arquivo de conteúdo por matéria, até 3 Ofícios cada (D-131).
    subjects: subjectIds.map((subjectId) => {
      const row = subjectRows.find(({ id }) => id === subjectId);
      // `null` não passa no arquivo de conteúdo: campo vazio sai.
      const subject = Object.fromEntries(
        Object.entries(row ?? { id: subjectId }).filter(([, value]) => value !== null),
      );
      return {
        subject,
        skills: skillIds.filter((id) => subjectOf.get(id) === subjectId).map(skillEntry),
      };
    }),
  };
}

const isSkillRequest = (request: JaneRequest): request is SkillRequest =>
  request.kind !== 'explicacoes' && request.skillId !== null;

// Devolve o código de saída: 0 deu certo (ou não havia pendências), 1 falhou, 2 uso errado.
export async function runJanePendingCli(args: readonly string[], io: ExportCliIo): Promise<number> {
  if (args.length > 0) {
    io.err('Uso: pnpm jane:pending   (sem opções; grava em imports/)');
    return 2;
  }
  try {
    const { db, close } = await (io.openDb ?? (() => openFromEnv(io.env)))();
    try {
      const now = io.now();
      const dir = io.dir ?? IMPORTS_DIR;
      const requests = await getJaneRequests(db, now);
      if (requests.length === 0) io.out('Nada a pedir à Jane agora.');
      else io.out(['O que pedir à Jane:', ...requests.map(({ text }) => `- ${text}`)].join('\n'));

      await exportPendingExplanations(db, now, dir, io.out);

      const content = requests.filter(isSkillRequest);
      const path = join(dir, `pendencias-jane-${await userDay(db, now)}.json`);
      if (content.length === 0) {
        io.out('Nenhum Ofício aguardando conteúdo. Nenhum arquivo foi criado.');
        // Um arquivo de mais cedo no mesmo dia ainda pediria o que já chegou.
        if (existsSync(path)) io.out(`O arquivo de antes está vencido, pode apagar: ${path}`);
        return 0;
      }
      const file = await pendingContent(db, content, now);
      await writeFile(path, `${JSON.stringify(file, null, 2)}\n`);
      io.out(
        `Ofícios aguardando conteúdo: ${new Set(content.map(({ skillId }) => skillId)).size}. Arquivo: ${path}`,
      );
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
