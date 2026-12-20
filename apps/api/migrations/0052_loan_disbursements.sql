-- B9 follow-up: extra money drawn on an existing contract loan (a second disbursement).
-- Each row raises the loan's principal from its date on and is linked to the "Đi vay" income entry
-- that put the money into a wallet; deleting that entry removes the disbursement.
CREATE TABLE `personal_contract_loan_disbursements` (
  `id` text PRIMARY KEY NOT NULL,
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `date` text NOT NULL,
  `amount` integer NOT NULL CHECK (`amount` > 0),
  `transaction_id` text REFERENCES `personal_transactions`(`id`) ON DELETE CASCADE,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_disbursements_user_idx` ON `personal_contract_loan_disbursements` (`user_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_disbursements_loan_idx` ON `personal_contract_loan_disbursements` (`loan_id`);
--> statement-breakpoint
CREATE INDEX `personal_contract_loan_disbursements_tx_idx` ON `personal_contract_loan_disbursements` (`transaction_id`);
