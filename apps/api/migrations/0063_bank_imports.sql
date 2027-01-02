-- Kept bank checks: the lines read from pictures, what they matched and what was done about them.
-- There is no column for a balance, a full account number, a file name or a picture.
CREATE TABLE personal_import_details (
  import_id text PRIMARY KEY NOT NULL REFERENCES personal_imports(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('pictures', 'video', 'receipt', 'statement')),
  bank text NOT NULL,
  period_from text,
  period_to text,
  counts text NOT NULL DEFAULT '{}',
  gaps text NOT NULL DEFAULT '[]',
  differences text NOT NULL DEFAULT '[]',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  left_at text,
  keep_until text NOT NULL,
  lines_removed_at text
);
--> statement-breakpoint
CREATE INDEX personal_import_details_user_idx ON personal_import_details (user_id);
--> statement-breakpoint
CREATE TABLE personal_bank_lines (
  id text PRIMARY KEY NOT NULL,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  import_id text NOT NULL REFERENCES personal_imports(id) ON DELETE CASCADE,
  ref_key text NOT NULL,
  wallet_id text REFERENCES personal_wallets(id) ON DELETE SET NULL,
  last4 text CHECK (last4 IS NULL OR last4 GLOB '[0-9][0-9][0-9][0-9]'),
  kind text NOT NULL,
  date text NOT NULL,
  time text NOT NULL,
  direction text,
  amount integer NOT NULL CHECK (typeof(amount) = 'integer'),
  currency text NOT NULL,
  code text,
  words text NOT NULL,
  doubts text NOT NULL DEFAULT '[]',
  confirmed text NOT NULL DEFAULT '[]' CHECK (json_type(confirmed) = 'array'),
  overlap_keep integer CHECK (overlap_keep IS NULL OR overlap_keep IN (0, 1)),
  state text NOT NULL,
  match_kind text,
  match_id text,
  chosen text,
  not_same text NOT NULL DEFAULT '[]',
  keep_mine text,
  item_id text,
  created_at text NOT NULL,
  delete_after text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX personal_bank_lines_import_ref_uq ON personal_bank_lines (import_id, ref_key);
--> statement-breakpoint
CREATE INDEX personal_bank_lines_user_ref_idx ON personal_bank_lines (user_id, ref_key);
--> statement-breakpoint
CREATE INDEX personal_bank_lines_delete_after_idx ON personal_bank_lines (delete_after);
--> statement-breakpoint
CREATE INDEX personal_bank_lines_item_idx ON personal_bank_lines (item_id);
--> statement-breakpoint
CREATE TABLE personal_bank_checked (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wallet_id text NOT NULL REFERENCES personal_wallets(id) ON DELETE CASCADE,
  import_id text NOT NULL REFERENCES personal_imports(id) ON DELETE CASCADE,
  checked_up_to text NOT NULL,
  PRIMARY KEY (user_id, wallet_id, import_id)
);
--> statement-breakpoint
CREATE TABLE personal_import_group_payments (
  import_id text NOT NULL REFERENCES personal_imports(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id text NOT NULL,
  trip_id text NOT NULL,
  person_name text NOT NULL,
  amount integer NOT NULL CHECK (typeof(amount) = 'integer'),
  created_at text NOT NULL,
  ref_key text NOT NULL,
  -- Only the first part of each recording holds the claim.
  generation text,
  UNIQUE (user_id, ref_key, generation),
  PRIMARY KEY (import_id, payment_id)
);
--> statement-breakpoint
CREATE INDEX personal_import_group_payments_user_idx ON personal_import_group_payments (user_id);
--> statement-breakpoint
CREATE TABLE personal_entries_to_update (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_id text NOT NULL REFERENCES personal_transactions(id) ON DELETE CASCADE,
  created_at text NOT NULL,
  PRIMARY KEY (user_id, transaction_id)
);
