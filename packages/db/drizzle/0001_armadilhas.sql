-- Armadilhas (D-113, D-124), escrita à mão. O drizzle-kit gera esta mudança
-- recriando `items` (CREATE __new_items, cópia, DROP TABLE items): a cópia lê
-- colunas que ainda não existem, e recriar `items` com as chaves estrangeiras
-- ligadas é o caminho de perder dado. Aqui é só ADD COLUMN e CREATE TRIGGER;
-- o snapshot e o journal são os que o drizzle-kit gerou. Os CHECKs têm os
-- mesmos nomes do schema (`src/schema/items.ts`). Os gatilhos não existem no
-- schema do drizzle: uma recriação futura de `items` os apagaria (o teste de
-- constraints pega).
ALTER TABLE `items` ADD COLUMN `trap_of` text
	CONSTRAINT "items_trap_only_choice_card" CHECK(trap_of IS NULL OR (kind = 'cartao' AND options_json IS NOT NULL))
	REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE `items` ADD COLUMN `trap_lure` integer
	CONSTRAINT "items_trap_lure_iff_trap_of" CHECK((trap_lure IS NULL) = (trap_of IS NULL))
	CONSTRAINT "items_trap_lure_range" CHECK(trap_lure IS NULL OR (trap_lure BETWEEN 0 AND 3 AND CAST(trap_lure AS text) <> answer));
--> statement-breakpoint
-- A origem existe (a chave estrangeira confere), é do mesmo Ofício e é
-- exercício: nem cartão (o que inclui outra armadilha) nem Explicação.
CREATE TRIGGER `items_trap_origin_insert` BEFORE INSERT ON `items`
WHEN NEW.trap_of IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'items_trap_origin: a origem da armadilha precisa ser exercício do mesmo Ofício (nem cartão nem Explicação)')
	WHERE NEW.trap_of = NEW.id OR EXISTS (
		SELECT 1 FROM items o
		WHERE o.id = NEW.trap_of
			AND (o.skill_id <> NEW.skill_id OR o.kind = 'cartao' OR COALESCE(o.dimension, '') = 'explicacao')
	);
END;
--> statement-breakpoint
CREATE TRIGGER `items_trap_origin_update` BEFORE UPDATE OF trap_of, skill_id ON `items`
WHEN NEW.trap_of IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'items_trap_origin: a origem da armadilha precisa ser exercício do mesmo Ofício (nem cartão nem Explicação)')
	WHERE EXISTS (
		SELECT 1 FROM items o
		WHERE o.id = NEW.trap_of
			AND (o.skill_id <> NEW.skill_id OR o.kind = 'cartao' OR COALESCE(o.dimension, '') = 'explicacao')
	);
END;
--> statement-breakpoint
-- A origem que já tem armadilha não vira cartão nem Explicação e não muda de Ofício.
CREATE TRIGGER `items_trap_origin_locked` BEFORE UPDATE OF kind, dimension, skill_id ON `items`
BEGIN
	SELECT RAISE(ABORT, 'items_trap_origin_locked: exercício com armadilha não vira cartão nem Explicação nem muda de Ofício')
	WHERE EXISTS (
		SELECT 1 FROM items t
		WHERE t.trap_of = NEW.id
			AND (t.skill_id <> NEW.skill_id OR NEW.kind = 'cartao' OR COALESCE(NEW.dimension, '') = 'explicacao')
	);
END;
