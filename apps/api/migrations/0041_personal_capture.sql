-- Personal capture inbox, keys and template learning tables (#118).
CREATE TABLE `personal_capture_keys` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `name` text NOT NULL,
  `key_hash` text NOT NULL UNIQUE,
  `last4` text NOT NULL,
  `created_at` text NOT NULL,
  `last_used_at` text,
  `revoked_at` text
);
--> statement-breakpoint
CREATE INDEX `personal_capture_keys_user_idx` ON `personal_capture_keys` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_capture_raw` (
  `item_id` text PRIMARY KEY NOT NULL REFERENCES `personal_planned_items`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `raw_text` text NOT NULL,
  `expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_capture_raw_expires_idx` ON `personal_capture_raw` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `personal_capture_templates` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `source` text NOT NULL,
  `fingerprint` text NOT NULL,
  `slots` text NOT NULL,
  `kind` text NOT NULL CHECK (`kind` IN ('payment', 'incoming', 'not_payment')),
  `uses` integer NOT NULL DEFAULT 0,
  `corrections` integer NOT NULL DEFAULT 0,
  `streak` integer NOT NULL DEFAULT 0,
  `last_used_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_capture_templates_uq` ON `personal_capture_templates` (`user_id`, `source`, `fingerprint`);
--> statement-breakpoint
CREATE INDEX `personal_capture_templates_user_source_idx` ON `personal_capture_templates` (`user_id`, `source`);
--> statement-breakpoint
CREATE TABLE `personal_capture_accounts` (
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `source` text NOT NULL,
  `last4` text NOT NULL,
  `wallet_id` text NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`user_id`, `source`, `last4`)
);
--> statement-breakpoint
CREATE TABLE `personal_merchant_memory` (
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `merchant_key` text NOT NULL,
  `bucket` text NOT NULL CHECK (`bucket` IN ('morning', 'midday', 'evening', 'night')),
  `category_id` text NOT NULL DEFAULT '',
  `wallet_id` text NOT NULL DEFAULT '',
  `count` integer NOT NULL DEFAULT 0,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`user_id`, `merchant_key`, `bucket`, `category_id`, `wallet_id`)
);
--> statement-breakpoint
CREATE TABLE `personal_capture_flags` (
  `item_id` text NOT NULL REFERENCES `personal_planned_items`(`id`) ON DELETE CASCADE,
  `match_kind` text NOT NULL CHECK (`match_kind` IN ('transaction', 'item', 'group_expense', 'group_payment')),
  `match_id` text NOT NULL,
  `created_at` text NOT NULL,
  PRIMARY KEY (`item_id`, `match_kind`, `match_id`)
);
--> statement-breakpoint
CREATE TABLE `personal_capture_seen` (
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `ref_key` text NOT NULL,
  `seen_at` text NOT NULL,
  PRIMARY KEY (`user_id`, `ref_key`)
);
--> statement-breakpoint
CREATE TABLE `personal_capture_counters` (
  `scope` text NOT NULL,
  `window` text NOT NULL,
  `count` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`scope`, `window`)
);
--> statement-breakpoint
CREATE TABLE `personal_wallet_credit` (
  `wallet_id` text PRIMARY KEY NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `credit_limit` integer,
  `reported_value` integer,
  `reported_at` text,
  `updated_at` text NOT NULL
);
