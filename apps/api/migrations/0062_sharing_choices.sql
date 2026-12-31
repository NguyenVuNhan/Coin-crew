ALTER TABLE personal_capture_consent ADD COLUMN booking_pictures_choice text CHECK (booking_pictures_choice IS NULL OR booking_pictures_choice IN ('yes', 'no'));
--> statement-breakpoint
ALTER TABLE personal_capture_consent ADD COLUMN messages_text_version integer;
--> statement-breakpoint
ALTER TABLE personal_capture_consent ADD COLUMN samples_text_version integer;
--> statement-breakpoint
ALTER TABLE personal_capture_consent ADD COLUMN booking_pictures_text_version integer;
--> statement-breakpoint
ALTER TABLE personal_capture_consent ADD COLUMN samples_decided_at text;
--> statement-breakpoint
ALTER TABLE personal_capture_consent ADD COLUMN booking_pictures_decided_at text;
--> statement-breakpoint
ALTER TABLE capture_samples ADD COLUMN owner_user_id text REFERENCES users(id) ON DELETE CASCADE;
--> statement-breakpoint
CREATE INDEX capture_samples_owner_idx ON capture_samples (owner_user_id);
