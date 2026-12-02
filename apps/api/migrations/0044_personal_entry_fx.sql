CREATE TABLE personal_transaction_fx (
  transaction_id text PRIMARY KEY REFERENCES personal_transactions(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  currency text NOT NULL,
  amount integer NOT NULL,
  rate real NOT NULL,
  rate_mode text NOT NULL CHECK (rate_mode IN ('rate','total')),
  rate_source text NOT NULL CHECK (rate_source IN ('online','last','manual')),
  created_at text NOT NULL
);
--> statement-breakpoint
CREATE INDEX personal_tx_fx_user_cur_idx ON personal_transaction_fx (user_id, currency, created_at);
