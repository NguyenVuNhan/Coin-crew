-- Money moved for a direct buy, sale or deposit: both transfer legs point at the entry they belong to.
ALTER TABLE `personal_transactions` ADD COLUMN `parent_tx_id` text;
--> statement-breakpoint
CREATE INDEX `personal_tx_parent_idx` ON `personal_transactions` (`parent_tx_id`) WHERE `parent_tx_id` IS NOT NULL;
