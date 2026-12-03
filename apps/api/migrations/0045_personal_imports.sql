-- Personal spreadsheet import tables (#119).
CREATE TABLE `personal_imports` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `provider` text NOT NULL CHECK (`provider` IN ('gemini', 'sheet')),
  `header_fingerprint` text NOT NULL,
  `rows_hash` text NOT NULL,
  `row_count` integer NOT NULL,
  `sent_count` integer NOT NULL DEFAULT 0,
  `unreadable_count` integer NOT NULL DEFAULT 0,
  `first_date` text,
  `last_date` text,
  `status` text NOT NULL DEFAULT 'sending' CHECK (`status` IN ('sending', 'done', 'undoing', 'undone')),
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  `undone_at` text
);
--> statement-breakpoint
CREATE INDEX `personal_imports_user_created_idx` ON `personal_imports` (`user_id`, `created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_imports_active_hash_uq` ON `personal_imports` (`user_id`, `rows_hash`) WHERE `status` IN ('sending', 'done');
--> statement-breakpoint
CREATE TABLE `personal_import_items` (
  `import_id` text NOT NULL REFERENCES `personal_imports`(`id`) ON DELETE CASCADE,
  `item_id` text NOT NULL,
  `ref_key` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  PRIMARY KEY (`import_id`, `item_id`)
);
--> statement-breakpoint
CREATE INDEX `personal_import_items_user_item_idx` ON `personal_import_items` (`user_id`, `item_id`);
--> statement-breakpoint
CREATE TABLE `personal_import_replaced` (
  `import_id` text NOT NULL REFERENCES `personal_imports`(`id`) ON DELETE CASCADE,
  `item_id` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `snapshot` text NOT NULL,
  `created_at` text NOT NULL,
  PRIMARY KEY (`import_id`, `item_id`)
);
--> statement-breakpoint
CREATE TABLE `personal_import_mappings` (
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `header_fingerprint` text NOT NULL,
  `mapping` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`user_id`, `header_fingerprint`)
);
--> statement-breakpoint
CREATE TABLE `personal_import_names` (
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `kind` text NOT NULL CHECK (`kind` IN ('wallet', 'category', 'to_wallet_default')),
  `name_key` text NOT NULL,
  `target_id` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`user_id`, `kind`, `name_key`)
);
