-- Personal activity log for the Spending Book feed.
CREATE TABLE IF NOT EXISTS `personal_activity` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `action` text NOT NULL,
  `origin` text NOT NULL,
  `transaction_id` text,
  `batch_ref` text,
  `details_json` text NOT NULL,
  `actor_device` text,
  `created_at` text NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_activity_user_created_idx` ON `personal_activity` (`user_id`,`created_at`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_activity_batch_uq` ON `personal_activity` (`user_id`,`batch_ref`) WHERE "batch_ref" IS NOT NULL AND "action" = 'batch_added';
