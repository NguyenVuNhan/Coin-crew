-- Saving goals: the date becomes optional, and a dated goal remembers that it was reached.
CREATE TABLE `personal_saving_goals_new` (
  `wallet_id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `target_amount` integer NOT NULL,
  `target_date` text,
  `reached_at` text,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`wallet_id`) REFERENCES `personal_wallets`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
  CONSTRAINT "personal_saving_goals_target_amount_check" CHECK("target_amount" >= 0)
);
--> statement-breakpoint
INSERT INTO `personal_saving_goals_new` (`wallet_id`, `user_id`, `target_amount`, `target_date`, `updated_at`)
SELECT `wallet_id`, `user_id`, `target_amount`, `target_date`, `updated_at` FROM `personal_saving_goals`;
--> statement-breakpoint
DROP TABLE `personal_saving_goals`;
--> statement-breakpoint
ALTER TABLE `personal_saving_goals_new` RENAME TO `personal_saving_goals`;
--> statement-breakpoint
CREATE INDEX `personal_saving_goals_user_idx` ON `personal_saving_goals` (`user_id`);
