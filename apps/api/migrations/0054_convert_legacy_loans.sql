-- Loans created before 0053 have no settings or baseline, so the loan pages and edits answer 404.
-- Convert those without activity, where the outstanding principal is still the contract principal.
-- Loans with payments, draws or bank figures need migrateLoan (loanMigration.ts), which reconciles
-- them. The rows match what migrateLoan writes, including the anchor ID.
INSERT INTO `personal_loan_principal_anchors` (`id`, `user_id`, `loan_id`, `date`, `principal`, `kind`, `created_at`)
SELECT 'loan-cutover:1:' || json_array(l.`user_id`, l.`id`), l.`user_id`, l.`id`,
       date('now', '+7 hours'), l.`principal`, 'cutover', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `personal_contract_loans` AS l
WHERE NOT EXISTS (SELECT 1 FROM `personal_loan_settings` AS s WHERE s.`loan_id` = l.`id`)
  AND NOT EXISTS (SELECT 1 FROM `personal_loan_principal_anchors` AS a WHERE a.`loan_id` = l.`id`)
  AND NOT EXISTS (SELECT 1 FROM `personal_contract_loan_payments` AS p WHERE p.`loan_id` = l.`id`)
  AND NOT EXISTS (SELECT 1 FROM `personal_contract_loan_disbursements` AS d WHERE d.`loan_id` = l.`id`)
  AND NOT EXISTS (SELECT 1 FROM `personal_contract_loan_figures` AS f WHERE f.`loan_id` = l.`id`);
--> statement-breakpoint
-- An end date before the baseline would make every edit fail validation, so leave it out.
INSERT INTO `personal_loan_settings` (`loan_id`, `user_id`, `scheduled_end_date`, `cutover_date`, `cutover_version`, `needs_review`, `revision`, `created_at`, `updated_at`)
SELECT l.`id`, l.`user_id`,
       CASE WHEN l.`end_date` > l.`start_date` AND l.`end_date` >= a.`date` THEN l.`end_date` END,
       a.`date`, 1, 1, 0, a.`created_at`, a.`created_at`
FROM `personal_loan_principal_anchors` AS a
JOIN `personal_contract_loans` AS l ON l.`user_id` = a.`user_id` AND l.`id` = a.`loan_id`
WHERE a.`id` = 'loan-cutover:1:' || json_array(l.`user_id`, l.`id`) AND a.`reversed_at` IS NULL
  AND NOT EXISTS (SELECT 1 FROM `personal_loan_settings` AS s WHERE s.`loan_id` = l.`id`);
