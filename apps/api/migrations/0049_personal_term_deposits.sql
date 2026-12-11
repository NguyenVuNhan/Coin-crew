-- Term deposits in saving wallets and deposit maturity reminder settings.
CREATE TABLE `personal_term_deposits` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `wallet_id` text NOT NULL REFERENCES `personal_wallets`(`id`) ON DELETE CASCADE,
  `amount` integer NOT NULL CHECK (`amount` > 0),
  `rate_bps` integer NOT NULL CHECK (`rate_bps` BETWEEN 0 AND 10000),
  `start_date` text NOT NULL,
  `end_date` text NOT NULL,
  `status` text NOT NULL DEFAULT 'active' CHECK (`status` IN ('active', 'matured', 'closed_early')),
  `deposit_tx_id` text NOT NULL,
  `principal_tx_id` text,
  `interest_tx_id` text,
  `reminded_before_for` text,
  `reminded_day_for` text,
  `note` text,
  `closed_at` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  CHECK (`end_date` > `start_date`)
);
--> statement-breakpoint
CREATE INDEX `personal_term_deposits_user_status_end_idx` ON `personal_term_deposits` (`user_id`, `status`, `end_date`);
--> statement-breakpoint
CREATE INDEX `personal_term_deposits_status_end_idx` ON `personal_term_deposits` (`status`, `end_date`);
--> statement-breakpoint
ALTER TABLE `user_notification_settings` ADD COLUMN `deposit_reminders` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `user_notification_settings` ADD COLUMN `deposit_reminder_days` integer NOT NULL DEFAULT 5;
