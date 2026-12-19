-- The app is free for everyone; Supporter ($10/year) is a badge only.
-- Pro (lifetime) and the no-card trial are gone.
ALTER TABLE "user" DROP COLUMN IF EXISTS "pro_purchased_at";
ALTER TABLE "user" DROP COLUMN IF EXISTS "trial_ends_at";
