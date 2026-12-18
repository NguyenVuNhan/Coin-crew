ALTER TABLE `users` ADD COLUMN `delete_after` text;
--> statement-breakpoint
CREATE INDEX `users_delete_after_idx` ON `users` (`delete_after`) WHERE `delete_after` IS NOT NULL;
