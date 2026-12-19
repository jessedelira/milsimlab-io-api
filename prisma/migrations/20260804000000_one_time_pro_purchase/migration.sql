-- Convert billing from a recurring Stripe subscription to a one-time Pro
-- purchase. Pro access now runs until pro_expires_at; buying again extends it.

ALTER TABLE "user" ADD COLUMN "pro_expires_at" TIMESTAMP(3);

-- Anyone paying at cutover keeps the access they already paid for: their Pro
-- runs through the end of their current billing period. (Their Stripe
-- subscription itself must be canceled in the Stripe dashboard — the API no
-- longer manages subscriptions.)
UPDATE "user"
SET "pro_expires_at" = "subscription_period_end"
WHERE "subscription_tier" = 'pro'
  AND "subscription_status" IN ('active', 'trialing')
  AND "subscription_period_end" IS NOT NULL;

DROP INDEX "user_stripe_subscription_id_key";

ALTER TABLE "user" DROP COLUMN "stripe_subscription_id";
ALTER TABLE "user" DROP COLUMN "subscription_tier";
ALTER TABLE "user" DROP COLUMN "subscription_status";
ALTER TABLE "user" DROP COLUMN "subscription_period_end";
