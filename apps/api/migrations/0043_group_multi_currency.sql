ALTER TABLE trips ADD COLUMN multi_currency integer NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE exchange_rates_cache (
  base_currency text PRIMARY KEY,
  rates_json text NOT NULL,
  fetched_at text NOT NULL
);
