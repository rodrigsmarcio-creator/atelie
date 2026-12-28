-- Reversão da 0003_pratica_livre, escrita à mão (D-064). Os downs rodam do último para o
-- primeiro. Perde só a marca: as tentativas de prática livre ficam e passam a contar como
-- tentativas comuns, então rode o `memory:rebuild` depois (elas entram nas provas, no FSRS e
-- no XP). Por fim apaga a linha da 0003 no registro do migrator (`created_at` é o `when` da
-- 0003 no meta/_journal.json); sem isso o migrate seguinte a pularia.
ALTER TABLE `review_logs` DROP COLUMN `free_practice`;
DELETE FROM `__drizzle_migrations` WHERE `created_at` = 1798427160321;
