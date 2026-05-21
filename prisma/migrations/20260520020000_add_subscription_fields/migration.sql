-- Add subscription / Stripe linkage columns to user.

ALTER TABLE "user"
    ADD COLUMN "stripe_customer_id" TEXT,
    ADD COLUMN "stripe_subscription_id" TEXT,
    ADD COLUMN "subscription_tier" TEXT NOT NULL DEFAULT 'free',
    ADD COLUMN "subscription_status" TEXT,
    ADD COLUMN "subscription_period_end" TIMESTAMP(3);

CREATE UNIQUE INDEX "user_stripe_customer_id_key"
    ON "user"("stripe_customer_id");

CREATE UNIQUE INDEX "user_stripe_subscription_id_key"
    ON "user"("stripe_subscription_id");
