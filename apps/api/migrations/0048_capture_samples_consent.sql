-- Separate sample-sharing consent from AI reading (#121, critique F1).
-- `choice` keeps meaning "AI may read hard notifications"; `samples_choice` is "share masked samples".
-- Accounts that already said yes or no to the one bundled question keep that answer for both.
ALTER TABLE `personal_capture_consent` ADD COLUMN `samples_choice` text CHECK (`samples_choice` IS NULL OR `samples_choice` IN ('yes', 'no'));
--> statement-breakpoint
UPDATE `personal_capture_consent` SET `samples_choice` = `choice` WHERE `choice` IS NOT NULL;
