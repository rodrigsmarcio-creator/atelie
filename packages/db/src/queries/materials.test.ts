import { afterEach, beforeEach, expect, test } from 'vitest';
import { baseRows, insertRow, openMigratedDrizzle } from '../test-db';
import { saveMarkdown } from './materials';

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
beforeEach(async () => {
  db = await openMigratedDrizzle();
});
afterEach(() => {
  db.$client.close();
});

const cite = (id: string, path: string) =>
  insertRow(db.$client, 'materials', { ...baseRows.materials, id, kind: 'markdown', path });
const rows = async () =>
  (await db.$client.execute('SELECT id, path, body FROM materials ORDER BY id')).rows.map((r) => ({
    ...r,
  }));
const save = (name: string, body = 'texto') => saveMarkdown(db, name, body, () => 'novo');

test('nome novo cria o material; o mesmo texto de novo não muda nada', async () => {
  expect(await save('limites.md')).toEqual({
    status: 'salvo',
    materialId: 'novo',
    title: 'limites',
    created: true,
  });
  const again = await saveMarkdown(db, 'limites.md', 'texto', () => 'outro');
  expect(again).toMatchObject({ status: 'salvo', materialId: 'novo', created: false });
  expect(await rows()).toEqual([{ id: 'novo', path: 'limites.md', body: 'texto' }]);
});

test('texto diferente é recusado e o guardado fica', async () => {
  await save('limites.md');
  expect(await save('limites.md', 'outro')).toEqual({
    status: 'texto_diferente',
    path: 'limites.md',
  });
  expect(await rows()).toMatchObject([{ body: 'texto' }]);
});

test('citado antes com pasta: o nome sem pasta preenche o texto dele', async () => {
  await cite('citado', 'calculo/limites.md');
  expect(await save('limites.md')).toMatchObject({ materialId: 'citado', created: false });
  expect(await rows()).toEqual([{ id: 'citado', path: 'calculo/limites.md', body: 'texto' }]);
});

test('o caminho exato ganha do nome parecido, e com pasta não procura outro', async () => {
  await cite('a', 'limites.md');
  await cite('b', 'calculo/limites.md');
  expect(await save('limites.md')).toMatchObject({ materialId: 'a' });
  expect(await save('redes/limites.md')).toMatchObject({ materialId: 'novo', created: true });
});

test('dois materiais com o mesmo nome de arquivo: não escolhe', async () => {
  await cite('a', 'calculo/limites.md');
  await cite('b', 'redes/limites.md');
  expect(await save('limites.md')).toEqual({
    status: 'nome_ambiguo',
    paths: ['calculo/limites.md', 'redes/limites.md'],
  });
  expect(await rows()).toMatchObject([{ body: null }, { body: null }]);
});

test.each([
  '../fora.md',
  '/raiz.md',
  'pasta\\nome.md',
  '.md',
  'nota.pdf',
  'https://x.example/a.md',
])('nome recusado: %s', async (name) => {
  expect(await save(name)).toMatchObject({ status: 'nome_invalido' });
  expect(await rows()).toEqual([]);
});
