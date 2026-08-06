-- Optional Supporter subscription ($10/year): priority support and direct
-- feature requests. Separate from the one-time lifetime Pro purchase and
-- does not gate app features.

ALTER TABLE "user" ADD COLUMN "supporter_until" TIMESTAMP(3);
ALTER TABLE "user" ADD COLUMN "stripe_subscription_id" TEXT;

CREATE UNIQUE INDEX "user_stripe_subscription_id_key" ON "user"("stripe_subscription_id");
