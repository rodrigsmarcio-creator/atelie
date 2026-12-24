// Estado do Ateliê: schema Drizzle, migrations, consultas e importação.
// Regras em docs/04-dados.md.
export { createDb, type Db } from './client';
export * from './schema';
export * from './import';
export * from './queries/settings';
export * from './queries/snapshot';
