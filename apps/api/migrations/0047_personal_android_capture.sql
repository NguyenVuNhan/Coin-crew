-- Android notification capture consent, AI queue, AI call log and anonymous samples (#121).
CREATE TABLE `personal_capture_consent` (
  `user_id` text PRIMARY KEY NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `choice` text CHECK (`choice` IS NULL OR `choice` IN ('yes', 'no')),
  `decided_at` text,
  `apps_json` text,
  `last_test_at` text
);
--> statement-breakpoint
CREATE TABLE `personal_capture_ai_queue` (
  `item_id` text PRIMARY KEY NOT NULL REFERENCES `personal_planned_items`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `attempts` integer NOT NULL DEFAULT 0,
  `last_error` text,
  `next_run_at` text NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_capture_ai_queue_next_run_idx` ON `personal_capture_ai_queue` (`next_run_at`);
--> statement-breakpoint
CREATE TABLE `personal_capture_ai_calls` (
  `id` text PRIMARY KEY NOT NULL,
  `provider` text NOT NULL,
  `ok` integer NOT NULL,
  `error_code` text,
  `latency_ms` integer NOT NULL,
  `items` integer NOT NULL,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_capture_ai_calls_created_idx` ON `personal_capture_ai_calls` (`created_at`);
--> statement-breakpoint
CREATE TABLE `capture_samples` (
  `id` text PRIMARY KEY NOT NULL,
  `source` text NOT NULL,
  `fingerprint` text NOT NULL,
  `masked_text` text NOT NULL,
  `reason` text NOT NULL CHECK (`reason` IN ('unknown', 'corrected')),
  `corrected_fields` text,
  `created_at` text NOT NULL,
  `delivered_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `capture_samples_uq` ON `capture_samples` (`source`, `fingerprint`, `reason`);
--> statement-breakpoint
CREATE INDEX `capture_samples_delivered_idx` ON `capture_samples` (`delivered_at`, `created_at`);
