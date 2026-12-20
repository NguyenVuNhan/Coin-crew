-- Add owner-scoped loan and reservation records without rewriting legacy rows.
CREATE UNIQUE INDEX IF NOT EXISTS `personal_wallets_owner_id_uq` ON `personal_wallets` (`user_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_tx_owner_id_uq` ON `personal_transactions` (`user_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_contract_loans_owner_id_uq` ON `personal_contract_loans` (`user_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_term_deposits_owner_wallet_id_uq` ON `personal_term_deposits` (`user_id`,`wallet_id`,`id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_reservations` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `name` text NOT NULL,
  `revision` integer DEFAULT 0 NOT NULL,
  `archived_at` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  CONSTRAINT "personal_reservations_revision_check" CHECK("revision" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservations_owner_id_uq` ON `personal_reservations` (`user_id`,`id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_reservation_holdings` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `reservation_id` text,
  `wallet_id` text NOT NULL,
  `kind` text NOT NULL,
  `deposit_id` text,
  `released_at` text,
  `created_at` text NOT NULL,
  FOREIGN KEY (`user_id`,`reservation_id`) REFERENCES `personal_reservations`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`wallet_id`) REFERENCES `personal_wallets`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`wallet_id`,`deposit_id`) REFERENCES `personal_term_deposits`(`user_id`,`wallet_id`,`id`) ON DELETE RESTRICT,
  CONSTRAINT "personal_reservation_holdings_kind_check" CHECK(
      ("kind" = 'cash' AND "deposit_id" IS NULL) OR
      ("kind" = 'deposit' AND ("deposit_id" IS NOT NULL OR "released_at" IS NOT NULL))
    )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservation_holdings_owner_id_uq` ON `personal_reservation_holdings` (`user_id`,`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_holdings_purpose_idx` ON `personal_reservation_holdings` (`user_id`,`reservation_id`,`released_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_holdings_wallet_idx` ON `personal_reservation_holdings` (`user_id`,`wallet_id`,`deposit_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservation_holdings_active_deposit_uq` ON `personal_reservation_holdings` (`deposit_id`) WHERE "deposit_id" IS NOT NULL AND "released_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservation_holdings_active_cash_uq` ON `personal_reservation_holdings` (`user_id`,`wallet_id`,`reservation_id`) WHERE "kind" = 'cash' AND "reservation_id" IS NOT NULL AND "released_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservation_holdings_active_free_uq` ON `personal_reservation_holdings` (`user_id`,`wallet_id`) WHERE "kind" = 'cash' AND "reservation_id" IS NULL AND "released_at" IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_reservation_movements` (
  `sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `id` text NOT NULL,
  `user_id` text NOT NULL,
  `reservation_id` text,
  `from_holding_id` text,
  `to_holding_id` text,
  `kind` text NOT NULL,
  `amount` integer NOT NULL,
  `date` text NOT NULL,
  `origin_movement_id` text,
  `reverses_movement_id` text,
  `transaction_id` text,
  `created_at` text NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`reservation_id`) REFERENCES `personal_reservations`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`from_holding_id`) REFERENCES `personal_reservation_holdings`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`to_holding_id`) REFERENCES `personal_reservation_holdings`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`transaction_id`) REFERENCES `personal_transactions`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`origin_movement_id`) REFERENCES `personal_reservation_movements`(`user_id`,`id`) ON DELETE no action,
  FOREIGN KEY (`user_id`,`reverses_movement_id`) REFERENCES `personal_reservation_movements`(`user_id`,`id`) ON DELETE no action,
  CONSTRAINT "personal_reservation_movements_amount_check" CHECK(typeof("amount") = 'integer' AND "amount" BETWEEN 0 AND 9007199254740991 AND "amount" > 0),
  CONSTRAINT "personal_reservation_movements_kind_check" CHECK("kind" IN ('contribution', 'earnings', 'move', 'release', 'payment', 'spend', 'reversal')),
  CONSTRAINT "personal_reservation_movements_holding_check" CHECK(
      ("kind" IN ('contribution', 'earnings') AND "from_holding_id" IS NULL AND
       "to_holding_id" IS NOT NULL AND "origin_movement_id" IS NULL) OR
      ("kind" IN ('move', 'release') AND "from_holding_id" IS NOT NULL AND "to_holding_id" IS NOT NULL) OR
      ("kind" IN ('payment', 'spend') AND "from_holding_id" IS NOT NULL AND "to_holding_id" IS NULL) OR
      ("kind" = 'reversal' AND "from_holding_id" IS NULL AND "to_holding_id" IS NULL AND "origin_movement_id" IS NULL)
    ),
  CONSTRAINT "personal_reservation_movements_origin_check" CHECK("origin_movement_id" IS NULL OR "origin_movement_id" <> "id"),
  CONSTRAINT "personal_reservation_movements_reversal_check" CHECK(
      ("kind" = 'reversal' AND "reverses_movement_id" IS NOT NULL AND "reverses_movement_id" <> "id") OR
      ("kind" <> 'reversal' AND "reverses_movement_id" IS NULL)
    )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservation_movements_id_unique` ON `personal_reservation_movements` (`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservation_movements_owner_id_uq` ON `personal_reservation_movements` (`user_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_reservation_movements_reverse_uq` ON `personal_reservation_movements` (`user_id`,`reverses_movement_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_movements_origin_idx` ON `personal_reservation_movements` (`user_id`,`origin_movement_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_movements_date_idx` ON `personal_reservation_movements` (`user_id`,`date`,`sequence`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_movements_purpose_idx` ON `personal_reservation_movements` (`user_id`,`reservation_id`,`date`,`sequence`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_movements_from_idx` ON `personal_reservation_movements` (`user_id`,`from_holding_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_movements_to_idx` ON `personal_reservation_movements` (`user_id`,`to_holding_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_reservation_movements_tx_idx` ON `personal_reservation_movements` (`user_id`,`transaction_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_loan_settings` (
  `loan_id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `reservation_id` text,
  `monthly_target` integer,
  `scheduled_end_date` text,
  `cutover_date` text,
  `cutover_version` integer,
  `needs_review` integer DEFAULT false NOT NULL,
  `revision` integer DEFAULT 0 NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`user_id`,`loan_id`) REFERENCES `personal_contract_loans`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`reservation_id`) REFERENCES `personal_reservations`(`user_id`,`id`) ON DELETE RESTRICT,
  CONSTRAINT "personal_loan_settings_target_check" CHECK("monthly_target" IS NULL OR (typeof("monthly_target") = 'integer' AND "monthly_target" BETWEEN 0 AND 9007199254740991)),
  CONSTRAINT "personal_loan_settings_revision_check" CHECK("revision" >= 0),
  CONSTRAINT "personal_loan_settings_review_check" CHECK("needs_review" IN (0, 1)),
  CONSTRAINT "personal_loan_settings_cutover_check" CHECK(
      ("cutover_date" IS NULL AND "cutover_version" IS NULL) OR
      ("cutover_date" IS NOT NULL AND "cutover_version" IS NOT NULL AND "cutover_version" > 0)
    )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_loan_settings_owner_idx` ON `personal_loan_settings` (`user_id`,`loan_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_loan_settings_reservation_uq` ON `personal_loan_settings` (`user_id`,`reservation_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_loan_obligations` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `loan_id` text NOT NULL,
  `type` text NOT NULL,
  `date` text NOT NULL,
  `principal` integer DEFAULT 0 NOT NULL,
  `interest` integer DEFAULT 0 NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`user_id`,`loan_id`) REFERENCES `personal_contract_loans`(`user_id`,`id`) ON DELETE RESTRICT,
  CONSTRAINT "personal_loan_obligations_principal_check" CHECK(typeof("principal") = 'integer' AND "principal" BETWEEN 0 AND 9007199254740991),
  CONSTRAINT "personal_loan_obligations_interest_check" CHECK(typeof("interest") = 'integer' AND "interest" BETWEEN 0 AND 9007199254740991),
  CONSTRAINT "personal_loan_obligations_type_check" CHECK("type" = 'annual' OR ("type" = 'monthly' AND "principal" = 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_loan_obligations_owner_loan_id_uq` ON `personal_loan_obligations` (`user_id`,`loan_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_loan_obligations_type_date_uq` ON `personal_loan_obligations` (`user_id`,`loan_id`,`type`,`date`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_loan_obligations_date_idx` ON `personal_loan_obligations` (`user_id`,`date`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_loan_payment_allocations` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `loan_id` text NOT NULL,
  `transaction_id` text,
  `obligation_id` text,
  `date` text NOT NULL,
  `principal` integer DEFAULT 0 NOT NULL,
  `extra_principal` integer DEFAULT 0 NOT NULL,
  `interest` integer DEFAULT 0 NOT NULL,
  `fee` integer DEFAULT 0 NOT NULL,
  `source` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`user_id`,`loan_id`) REFERENCES `personal_contract_loans`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`loan_id`,`obligation_id`) REFERENCES `personal_loan_obligations`(`user_id`,`loan_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`transaction_id`) REFERENCES `personal_transactions`(`user_id`,`id`) ON DELETE RESTRICT,
  CONSTRAINT "personal_loan_payment_allocations_principal_check" CHECK(typeof("principal") = 'integer' AND "principal" BETWEEN 0 AND 9007199254740991),
  CONSTRAINT "personal_loan_payment_allocations_extra_principal_check" CHECK(typeof("extra_principal") = 'integer' AND "extra_principal" BETWEEN 0 AND 9007199254740991),
  CONSTRAINT "personal_loan_payment_allocations_interest_check" CHECK(typeof("interest") = 'integer' AND "interest" BETWEEN 0 AND 9007199254740991),
  CONSTRAINT "personal_loan_payment_allocations_fee_check" CHECK(typeof("fee") = 'integer' AND "fee" BETWEEN 0 AND 9007199254740991),
  CONSTRAINT "personal_loan_payment_allocations_total_check" CHECK("principal" + "extra_principal" + "interest" + "fee" BETWEEN 1 AND 9007199254740991),
  CONSTRAINT "personal_loan_payment_allocations_source_check" CHECK(
      ("source" = 'wallet' AND "transaction_id" IS NOT NULL) OR
      ("source" = 'other' AND "transaction_id" IS NULL)
    )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_loan_payment_allocations_tx_uq` ON `personal_loan_payment_allocations` (`user_id`,`transaction_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_loan_payment_allocations_date_idx` ON `personal_loan_payment_allocations` (`user_id`,`loan_id`,`date`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_loan_payment_allocations_due_idx` ON `personal_loan_payment_allocations` (`user_id`,`loan_id`,`obligation_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_loan_principal_anchors` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `loan_id` text NOT NULL,
  `date` text NOT NULL,
  `principal` integer NOT NULL,
  `kind` text NOT NULL,
  `supersedes_anchor_id` text,
  `reversed_at` text,
  `created_at` text NOT NULL,
  FOREIGN KEY (`user_id`,`loan_id`) REFERENCES `personal_contract_loans`(`user_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`user_id`,`loan_id`,`supersedes_anchor_id`) REFERENCES `personal_loan_principal_anchors`(`user_id`,`loan_id`,`id`) ON DELETE no action,
  CONSTRAINT "personal_loan_principal_anchors_principal_check" CHECK(typeof("principal") = 'integer' AND "principal" BETWEEN 0 AND 9007199254740991),
  CONSTRAINT "personal_loan_principal_anchors_kind_check" CHECK("kind" IN ('opening', 'cutover', 'correction')),
  CONSTRAINT "personal_loan_principal_anchors_supersedes_check" CHECK("supersedes_anchor_id" IS NULL OR "supersedes_anchor_id" <> "id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_loan_principal_anchors_owner_loan_id_uq` ON `personal_loan_principal_anchors` (`user_id`,`loan_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `personal_loan_principal_anchors_baseline_uq` ON `personal_loan_principal_anchors` (`user_id`,`loan_id`) WHERE "kind" IN ('opening', 'cutover') AND "reversed_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_loan_principal_anchors_date_idx` ON `personal_loan_principal_anchors` (`user_id`,`loan_id`,`date`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `personal_loan_principal_anchors_supersedes_idx` ON `personal_loan_principal_anchors` (`user_id`,`loan_id`,`supersedes_anchor_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `personal_write_receipts` (
  `user_id` text NOT NULL,
  `request_id` text NOT NULL,
  `fingerprint` text NOT NULL,
  `result_json` text NOT NULL,
  `created_at` text NOT NULL,
  PRIMARY KEY(`user_id`, `request_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT,
  CONSTRAINT "personal_write_receipts_request_check" CHECK(length("request_id") > 0),
  CONSTRAINT "personal_write_receipts_fingerprint_check" CHECK(length("fingerprint") > 0),
  CONSTRAINT "personal_write_receipts_result_check" CHECK(json_valid("result_json"))
);
