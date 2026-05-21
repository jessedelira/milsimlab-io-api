-- Stripe webhook idempotency log. Insert event_id before processing; if the
-- primary key conflict fires, we know the event has already been handled.

CREATE TABLE "processed_stripe_event" (
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_stripe_event_pkey" PRIMARY KEY ("event_id")
);
