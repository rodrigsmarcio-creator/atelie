import { asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { newId } from '../import/ids';
import { materialKind, materialProblem, materialTitle } from '../import/material';
import { materials } from '../schema';

export type SaveMarkdownResult =
  | { status: 'salvo'; materialId: string; title: string; created: boolean }
  | { status: 'nome_invalido'; message: string }
  | { status: 'nome_ambiguo'; paths: string[] } // vários materiais com esse nome de arquivo
  | { status: 'texto_diferente'; path: string };

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/**
 * Guarda o texto de um `.md` na Biblioteca (D-036, D-063). O material pode já existir, porque
 * um Ofício o citou: vale o caminho exato e, se o nome veio sem pasta (o navegador só manda o
 * nome), o único que termina com ele. Texto já guardado nunca é trocado em silêncio: a
 * condição vai na própria gravação.
 */
export async function saveMarkdown(
  db: Db,
  name: string,
  body: string,
  generateId: () => string = newId,
): Promise<SaveMarkdownResult> {
  const problem =
    materialKind(name) === 'markdown' ? materialProblem(name) : 'o nome precisa terminar em .md';
  if (problem !== undefined) return { status: 'nome_invalido', message: problem };

  const cited = await db
    .select({ path: materials.path })
    .from(materials)
    .where(eq(materials.kind, 'markdown'))
    .orderBy(asc(materials.path));
  const paths = cited.flatMap(({ path }) => (path === null ? [] : [path]));
  let path = name;
  if (!paths.includes(name) && !name.includes('/')) {
    const sameFile = paths.filter((other) => baseName(other) === name);
    if (sameFile.length > 1) return { status: 'nome_ambiguo', paths: sameFile };
    path = sameFile[0] ?? name;
  }

  const id = generateId();
  const [saved] = await db
    .insert(materials)
    .values({ id, kind: 'markdown', title: materialTitle(path), path, body })
    .onConflictDoUpdate({
      target: materials.path,
      set: { body },
      setWhere: sql`${materials.body} IS NULL OR ${materials.body} = excluded.body`,
    })
    .returning({ id: materials.id, title: materials.title });
  if (saved === undefined) return { status: 'texto_diferente', path };
  return { status: 'salvo', materialId: saved.id, title: saved.title, created: saved.id === id };
}
