-- Payments used to be dated by the server's UTC day, so one recorded between 00:00 and 07:00 in
-- Vietnam got the previous day (issue #180). Re-date those to Vietnam's day (UTC+7). Only rows whose
-- day still equals the UTC day of their payment's first version are touched; every version of a
-- payment follows its root, so a later confirm or edit keeps the same day.
UPDATE `transactions`
SET `spent_on` = (
  SELECT date(r.`created_at`, '+7 hours') FROM `transactions` r WHERE r.`id` = `transactions`.`root_id`
)
WHERE `type` = 'payment'
  AND `spent_on` = (
    SELECT substr(r.`created_at`, 1, 10) FROM `transactions` r WHERE r.`id` = `transactions`.`root_id`
  )
  AND `spent_on` <> (
    SELECT date(r.`created_at`, '+7 hours') FROM `transactions` r WHERE r.`id` = `transactions`.`root_id`
  );
