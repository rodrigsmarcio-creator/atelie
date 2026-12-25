-- Reversão da 0002_hora_abertura, escrita à mão (D-064). Os downs rodam do último para o
-- primeiro: com a 0002 ainda registrada, o migrate pularia uma 0001 desfeita.
-- Perde as horas de abertura: as tentativas ficam e o dia delas volta a ser o do envio
-- (`reviewed_at`). Um novo migrate devolve as colunas vazias.
-- O gatilho sai primeiro, porque cita as colunas; `opened_at` sai antes de `opening_id`,
-- porque os CHECKs dela leem `opening_id`; o índice sai antes de `opening_id`, porque
-- coluna com índice não sai; a tabela por último, sem nada apontando para ela.
-- Por fim apaga a linha da 0002 no registro do migrator (`created_at` é o `when` da 0002 no
-- meta/_journal.json); sem isso o migrate seguinte a pularia.
DROP TRIGGER `review_logs_opening_match`;
ALTER TABLE `review_logs` DROP COLUMN `opened_at`;
DROP INDEX `review_logs_opening_id_unique`;
ALTER TABLE `review_logs` DROP COLUMN `opening_id`;
DROP TABLE `item_openings`;
DELETE FROM `__drizzle_migrations` WHERE `created_at` = 1798174076012;
