-- A deposit reserved for a loan now saves for that loan.
UPDATE `personal_term_deposits` SET `loan_id` = (
  SELECT s.`loan_id` FROM `personal_reservation_holdings` h
  JOIN `personal_loan_settings` s ON s.`user_id` = h.`user_id` AND s.`reservation_id` = h.`reservation_id`
  JOIN `personal_contract_loans` l ON l.`user_id` = s.`user_id` AND l.`id` = s.`loan_id` AND l.`archived_at` IS NULL
  WHERE h.`user_id` = `personal_term_deposits`.`user_id` AND h.`deposit_id` = `personal_term_deposits`.`id`
    AND h.`released_at` IS NULL
) WHERE `status` = 'active' AND `loan_id` IS NULL;
--> statement-breakpoint
-- Reservations are gone. Keep a copy, then empty the tables so old links cannot block a delete. No money moves.
CREATE TABLE `personal_reservation_archive` (
  `kind` text NOT NULL,
  `id` text NOT NULL,
  `user_id` text NOT NULL,
  `row_json` text NOT NULL,
  PRIMARY KEY (`kind`,`id`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'purpose', `id`, `user_id`,
  json_object('name', `name`, 'revision', `revision`, 'archived_at', `archived_at`, 'created_at', `created_at`, 'updated_at', `updated_at`)
FROM `personal_reservations`;
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'holding', `id`, `user_id`,
  json_object('reservation_id', `reservation_id`, 'wallet_id', `wallet_id`, 'kind', `kind`, 'deposit_id', `deposit_id`, 'released_at', `released_at`, 'created_at', `created_at`)
FROM `personal_reservation_holdings`;
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'movement', `id`, `user_id`,
  json_object('sequence', `sequence`, 'reservation_id', `reservation_id`, 'from_holding_id', `from_holding_id`, 'to_holding_id', `to_holding_id`,
    'kind', `kind`, 'amount', `amount`, 'date', `date`, 'origin_movement_id', `origin_movement_id`,
    'reverses_movement_id', `reverses_movement_id`, 'transaction_id', `transaction_id`, 'created_at', `created_at`)
FROM `personal_reservation_movements`;
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'loan_link', `loan_id`, `user_id`, json_object('reservation_id', `reservation_id`)
FROM `personal_loan_settings` WHERE `reservation_id` IS NOT NULL;
--> statement-breakpoint
UPDATE `personal_loan_settings` SET `reservation_id` = NULL WHERE `reservation_id` IS NOT NULL;
--> statement-breakpoint
DELETE FROM `personal_reservation_movements`;
--> statement-breakpoint
DELETE FROM `personal_reservation_holdings`;
--> statement-breakpoint
DELETE FROM `personal_reservations`;
