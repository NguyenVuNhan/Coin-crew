-- Personal allocation kinds, wallet settings, plans and wallet rates tables (#122).
CREATE TABLE `personal_alloc_kinds` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `name` text NOT NULL,
  `asset_group_name` text,
  `sort_order` integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_alloc_kinds_user_name_uq` ON `personal_alloc_kinds` (`user_id`, lower(`name`));
--> statement-breakpoint
CREATE INDEX `personal_alloc_kinds_user_idx` ON `personal_alloc_kinds` (`user_id`, `sort_order`);
--> statement-breakpoint
CREATE TABLE `personal_alloc_wallets` (
  `wallet_id` text PRIMARY KEY NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `kind_id` text REFERENCES `personal_alloc_kinds`(`id`) ON DELETE SET NULL,
  `fund_target` integer,
  `fund_target_currency` text,
  `fund_due_mmdd` text,
  `fund_priority` integer NOT NULL DEFAULT 0 CHECK (`fund_priority` IN (0, 1)),
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_alloc_wallets_user_idx` ON `personal_alloc_wallets` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_alloc_plans` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `name` text NOT NULL,
  `is_current` integer NOT NULL DEFAULT 0 CHECK (`is_current` IN (0, 1)),
  `lean_preset` text NOT NULL DEFAULT 'normal' CHECK (`lean_preset` IN ('none', 'gentle', 'normal', 'strong', 'fastest')),
  `round_step` integer NOT NULL DEFAULT 10000,
  `priority_cap_pct` integer NOT NULL DEFAULT 50,
  `trigger_rule_id` text REFERENCES `personal_recurring_rules`(`id`) ON DELETE SET NULL,
  `trigger_category_id` text REFERENCES `personal_categories`(`id`) ON DELETE SET NULL,
  `trigger_wallet_id` text REFERENCES `personal_wallets`(`id`) ON DELETE SET NULL,
  `sort_order` integer NOT NULL DEFAULT 0,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_alloc_plans_user_idx` ON `personal_alloc_plans` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_alloc_plans_current_uq` ON `personal_alloc_plans` (`user_id`) WHERE `is_current` = 1;
--> statement-breakpoint
CREATE TABLE `personal_alloc_plan_lines` (
  `id` text PRIMARY KEY NOT NULL,
  `plan_id` text NOT NULL REFERENCES `personal_alloc_plans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `line_type` text NOT NULL CHECK (`line_type` IN ('fixed', 'kind')),
  `sort_order` integer NOT NULL DEFAULT 0,
  `kind_id` text REFERENCES `personal_alloc_kinds`(`id`) ON DELETE CASCADE,
  `wallet_id` text REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `rule_id` text REFERENCES `personal_recurring_rules`(`id`) ON DELETE SET NULL,
  `amount` integer,
  `bps` integer CHECK (`bps` IS NULL OR `bps` BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE INDEX `personal_alloc_plan_lines_plan_idx` ON `personal_alloc_plan_lines` (`plan_id`, `sort_order`);
--> statement-breakpoint
CREATE INDEX `personal_alloc_plan_lines_user_idx` ON `personal_alloc_plan_lines` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_alloc_plan_services` (
  `plan_id` text NOT NULL REFERENCES `personal_alloc_plans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `kind_id` text NOT NULL REFERENCES `personal_alloc_kinds`(`id`) ON DELETE CASCADE,
  `wallet_id` text NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `bps` integer NOT NULL CHECK (`bps` BETWEEN 0 AND 10000),
  PRIMARY KEY (`plan_id`, `kind_id`, `wallet_id`)
);
--> statement-breakpoint
CREATE INDEX `personal_alloc_plan_services_user_idx` ON `personal_alloc_plan_services` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_wallet_rates` (
  `wallet_id` text PRIMARY KEY NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `for_amount` integer NOT NULL,
  `vnd_amount` integer NOT NULL,
  `set_on` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_wallet_rates_user_idx` ON `personal_wallet_rates` (`user_id`);
