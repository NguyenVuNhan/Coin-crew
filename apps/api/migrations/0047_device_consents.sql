-- Per-device privacy consent tracking so consent displays once per new account or unconsented device (#181).
CREATE TABLE `device_consents` (
  `device_hash` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `consented_at` text NOT NULL,
  PRIMARY KEY (`device_hash`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `device_consents_user_idx` ON `device_consents` (`user_id`);
