-- Hora de abertura da questão (D-116, D-125), escrita à mão. O drizzle-kit gera esta
-- mudança recriando `review_logs` (CREATE __new_review_logs, cópia, DROP TABLE), e recriar
-- o registro bruto, que não se apaga, é o pior lugar para perder dado. Aqui é só CREATE
-- TABLE, ADD COLUMN, CREATE UNIQUE INDEX e CREATE TRIGGER; o snapshot e o journal são os
-- que o drizzle-kit gerou. Os CHECKs têm os mesmos nomes do schema
-- (`src/schema/review_logs.ts`). O gatilho não existe no schema do drizzle: uma recriação
-- futura de `review_logs` o apagaria (o teste de constraints pega).
CREATE TABLE `item_openings` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`opened_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
ALTER TABLE `review_logs` ADD COLUMN `opening_id` text
	REFERENCES `item_openings`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `review_logs` ADD COLUMN `opened_at` text
	CONSTRAINT "review_logs_opened_before_review" CHECK(opened_at IS NULL OR opened_at <= reviewed_at)
	CONSTRAINT "review_logs_opening_pair" CHECK((opening_id IS NULL) = (opened_at IS NULL));
--> statement-breakpoint
CREATE UNIQUE INDEX `review_logs_opening_id_unique` ON `review_logs` (`opening_id`);
--> statement-breakpoint
-- A abertura existe, é do mesmo item e tem a mesma hora gravada em `item_openings`. Roda
-- antes da chave estrangeira e dos CHECKs: abertura inexistente e `opening_id` sem
-- `opened_at` são recusados aqui.
CREATE TRIGGER `review_logs_opening_match` BEFORE INSERT ON `review_logs`
WHEN NEW.opening_id IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'review_logs_opening_match: a abertura precisa existir, ser do mesmo item e ter a mesma hora')
	WHERE NOT EXISTS (
		SELECT 1 FROM item_openings o
		WHERE o.id = NEW.opening_id AND o.item_id = NEW.item_id AND o.opened_at = NEW.opened_at
	);
END;
