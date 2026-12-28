CREATE UNIQUE INDEX `personal_term_deposits_owner_id_uq` ON `personal_term_deposits` (`user_id`,`id`);
--> statement-breakpoint
CREATE TABLE `personal_deposit_loans` (
  `user_id` text NOT NULL,
  `deposit_id` text NOT NULL,
  `loan_id` text NOT NULL,
  `sort_order` integer NOT NULL,
  `typed_amount` integer,
  `final_amount` integer,
  `created_at` text NOT NULL,
  PRIMARY KEY (`deposit_id`,`loan_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade,
  FOREIGN KEY (`user_id`,`deposit_id`) REFERENCES `personal_term_deposits`(`user_id`,`id`) ON DELETE cascade,
  FOREIGN KEY (`user_id`,`loan_id`) REFERENCES `personal_contract_loans`(`user_id`,`id`) ON DELETE cascade,
  CONSTRAINT `personal_deposit_loans_order_check` CHECK (`sort_order` BETWEEN 0 AND 9),
  CONSTRAINT `personal_deposit_loans_typed_check` CHECK (`typed_amount` IS NULL OR (typeof(`typed_amount`) = 'integer' AND `typed_amount` BETWEEN 1 AND 9007199254740991)),
  CONSTRAINT `personal_deposit_loans_final_check` CHECK (`final_amount` IS NULL OR (typeof(`final_amount`) = 'integer' AND `final_amount` BETWEEN 0 AND 9007199254740991))
);
--> statement-breakpoint
CREATE INDEX `personal_deposit_loans_loan_idx` ON `personal_deposit_loans` (`user_id`,`loan_id`);
