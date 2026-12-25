// Banco pronto para os testes de outros pacotes (`@atelie/db/testing`): em memória, com a
// migration e, se pedido, o seed. O app nunca importa este arquivo.
export { seedDatabase } from './seed';
export { baseRows, insertRow, openMigratedDrizzle } from './test-db';
