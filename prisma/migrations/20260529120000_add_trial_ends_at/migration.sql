-- No-card trial window. Set to sign-up + 14 days on registration; when it
-- passes (and there is no active subscription) the account drops to read-only.
-- There is no longer a free tier.
ALTER TABLE "user" ADD COLUMN "trial_ends_at" TIMESTAMP(3);

-- Backfill: give every existing account a fresh 14-day trial from the moment
-- this migration runs, so removing the free tier doesn't instantly lock out
-- anyone who signed up under the old model. Paid users are unaffected (their
-- access comes from the active subscription regardless of this value).
UPDATE "user" SET "trial_ends_at" = NOW() + INTERVAL '14 days' WHERE "trial_ends_at" IS NULL;
