-- Reversão da 0001_armadilhas, escrita à mão (D-064). As armadilhas ficam,
-- arquivadas: sem `trap_of` elas seriam cartões comuns, e o histórico delas em
-- `review_logs` continua. Um novo migrate devolve as colunas vazias, então as
-- armadilhas que este down arquivou ficam arquivadas para sempre.
-- `trap_lure` sai antes de `trap_of`, porque os CHECKs dela leem `trap_of`.
-- Por fim apaga a linha da 0001 no registro do migrator (`created_at` é o
-- `when` da 0001 no meta/_journal.json); sem isso o migrate seguinte a pularia.
UPDATE `items` SET `archived_at` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE `trap_of` IS NOT NULL AND `archived_at` IS NULL;
DROP TRIGGER `items_trap_origin_locked`;
DROP TRIGGER `items_trap_origin_update`;
DROP TRIGGER `items_trap_origin_insert`;
ALTER TABLE `items` DROP COLUMN `trap_lure`;
ALTER TABLE `items` DROP COLUMN `trap_of`;
DELETE FROM `__drizzle_migrations` WHERE `created_at` = 1798171426274;
