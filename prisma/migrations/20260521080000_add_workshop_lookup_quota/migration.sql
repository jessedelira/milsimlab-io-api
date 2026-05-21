-- Per-user daily quota for the workshop lookup endpoint. Free users get
-- FREE_DAILY_LOOKUP_LIMIT lookups/day (see src/util/plan.ts); Pro is
-- unlimited and bypasses this table entirely. One row per user; the `day`
-- column holds YYYY-MM-DD in UTC and is compared against today's date to
-- decide whether to reset the count. Cache hits still count — the limit
-- is on "lookups" semantically, not on upstream fetches.

CREATE TABLE "workshop_lookup_quota" (
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workshop_lookup_quota_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "workshop_lookup_quota"
    ADD CONSTRAINT "workshop_lookup_quota_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
