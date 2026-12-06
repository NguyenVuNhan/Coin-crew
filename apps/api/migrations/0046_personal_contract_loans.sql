-- Personal contract (bank) loans, payments, figures, cover settings, planner and fixed-day triggers (#123).
CREATE TABLE `personal_contract_loans` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `name` text NOT NULL,
  `lender` text NOT NULL DEFAULT '',
  `principal` integer NOT NULL,
  `start_date` text NOT NULL,
  `end_date` text NOT NULL,
  `interest_json` text NOT NULL,
  `principal_mode` text NOT NULL DEFAULT 'free' CHECK (`principal_mode` IN ('free', 'equal', 'annuity')),
  `grace_end` text,
  `shorten_on_prepay` integer NOT NULL DEFAULT 1 CHECK (`shorten_on_prepay` IN (0, 1)),
  `day_count` text NOT NULL DEFAULT 'skip_first' CHECK (`day_count` IN ('skip_first', 'skip_last')),
  `fee_free_per_year` integer NOT NULL DEFAULT 0,
  `min_prepay` integer NOT NULL DEFAULT 0,
  `min_principal_per_year` integer NOT NULL DEFAULT 0,
  `paid_by` text NOT NULL DEFAULT 'owner' CHECK (`paid_by` IN ('owner', 'other')),
  `fund_wallet_id` text REFERENCES `personal_wallets`(`id`) ON DELETE SET NULL,
  `archived_at` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_contract_loans_user_idx` ON `personal_contract_loans` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_contract_loan_rates` (
  `id` text PRIMARY KEY NOT NULL,
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `from_date` text NOT NULL,
  `part_a_micro` integer NOT NULL,
  `part_b_micro` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_contract_loan_rates_loan_date_uq` ON `personal_contract_loan_rates` (`loan_id`, `from_date`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_rates_user_idx` ON `personal_contract_loan_rates` (`user_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_rates_loan_idx` ON `personal_contract_loan_rates` (`loan_id`);
--> statement-breakpoint
CREATE TABLE `personal_contract_loan_fees` (
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `from_month` integer NOT NULL,
  `fee_bps` integer NOT NULL,
  PRIMARY KEY (`loan_id`, `from_month`)
);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_fees_user_idx` ON `personal_contract_loan_fees` (`user_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_fees_loan_idx` ON `personal_contract_loan_fees` (`loan_id`);
--> statement-breakpoint
CREATE TABLE `personal_contract_loan_payments` (
  `id` text PRIMARY KEY NOT NULL,
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `date` text NOT NULL,
  `part` text NOT NULL CHECK (`part` IN ('principal', 'interest', 'fee')),
  `amount` integer NOT NULL,
  `transaction_id` text REFERENCES `personal_transactions`(`id`) ON DELETE CASCADE,
  `source` text NOT NULL DEFAULT 'wallet' CHECK (`source` IN ('wallet', 'other')),
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_payments_user_idx` ON `personal_contract_loan_payments` (`user_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_payments_loan_idx` ON `personal_contract_loan_payments` (`loan_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_payments_tx_idx` ON `personal_contract_loan_payments` (`transaction_id`);
--> statement-breakpoint
CREATE TABLE `personal_contract_loan_figures` (
  `id` text PRIMARY KEY NOT NULL,
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `date` text NOT NULL,
  `principal_left` integer NOT NULL,
  `interest_due` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personal_contract_loan_figures_loan_date_uq` ON `personal_contract_loan_figures` (`loan_id`, `date`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_figures_user_idx` ON `personal_contract_loan_figures` (`user_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_figures_loan_idx` ON `personal_contract_loan_figures` (`loan_id`);
--> statement-breakpoint
CREATE TABLE `personal_contract_loan_part_defaults` (
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `part` text NOT NULL CHECK (`part` IN ('principal', 'interest', 'fee')),
  `category_id` text REFERENCES `personal_categories`(`id`) ON DELETE SET NULL,
  `exclude_from_reports` integer NOT NULL DEFAULT 0 CHECK (`exclude_from_reports` IN (0, 1)),
  `tags_json` text NOT NULL DEFAULT '[]',
  PRIMARY KEY (`loan_id`, `part`)
);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_part_defaults_user_idx` ON `personal_contract_loan_part_defaults` (`user_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_part_defaults_loan_idx` ON `personal_contract_loan_part_defaults` (`loan_id`);
--> statement-breakpoint
CREATE TABLE `personal_loan_fund_settings` (
  `wallet_id` text PRIMARY KEY NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `cover_months` integer NOT NULL DEFAULT 12,
  `stress_micro` integer NOT NULL DEFAULT 20000,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_loan_fund_settings_user_idx` ON `personal_loan_fund_settings` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_alloc_plan_day_triggers` (
  `plan_id` text PRIMARY KEY NOT NULL REFERENCES `personal_alloc_plans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `day` integer NOT NULL CHECK (`day` BETWEEN 1 AND 28)
);
--> statement-breakpoint
CREATE INDEX `personal_alloc_plan_day_triggers_user_idx` ON `personal_alloc_plan_day_triggers` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_alloc_plan_loans` (
  `plan_id` text NOT NULL REFERENCES `personal_alloc_plans`(`id`) ON DELETE CASCADE,
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `mode` text NOT NULL CHECK (`mode` IN ('fixed', 'percent')),
  `amount` integer,
  `bps` integer,
  `sort_order` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`plan_id`, `loan_id`),
  CHECK ((`mode` = 'fixed' AND `amount` IS NOT NULL AND `amount` >= 0 AND `bps` IS NULL) OR (`mode` = 'percent' AND `bps` BETWEEN 1 AND 10000 AND `amount` IS NULL))
);
--> statement-breakpoint
CREATE INDEX `personal_alloc_plan_loans_user_idx` ON `personal_alloc_plan_loans` (`user_id`);
--> statement-breakpoint
CREATE TABLE `personal_saving_goals` (
  `wallet_id` text PRIMARY KEY NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `target_amount` integer NOT NULL CHECK (`target_amount` >= 0),
  `target_date` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_saving_goals_user_idx` ON `personal_saving_goals` (`user_id`);