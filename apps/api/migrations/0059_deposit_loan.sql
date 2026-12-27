-- The loan a term deposit saves for.
ALTER TABLE `personal_term_deposits` ADD COLUMN `loan_id` text REFERENCES `personal_contract_loans`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX `personal_term_deposits_loan_idx` ON `personal_term_deposits` (`user_id`,`loan_id`) WHERE `loan_id` IS NOT NULL;
