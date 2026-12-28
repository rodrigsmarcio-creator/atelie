-- Prática livre (ATL-224, D-140, D-151), escrita à mão. O drizzle-kit gera esta mudança
-- recriando `review_logs` (CREATE __new_review_logs, cópia, DROP TABLE), e recriar o registro
-- bruto, que não se apaga, é o pior lugar para perder dado; recriar também apagaria o gatilho
-- `review_logs_opening_match` da 0002. Aqui é só ADD COLUMN; o snapshot e o journal são os que
-- o drizzle-kit gerou. O CHECK tem o mesmo nome do schema (`src/schema/review_logs.ts`). As
-- tentativas que já existem ficam com 0: nenhuma era prática livre.
ALTER TABLE `review_logs` ADD COLUMN `free_practice` integer DEFAULT 0 NOT NULL
	CONSTRAINT "review_logs_free_practice_bool" CHECK(free_practice IN (0,1));
