-- Collection invites become pending → accepted/declined instead of auto-add.
-- (No existing rows yet — app pre-launch — so a backfill isn't needed.)

ALTER TABLE "collection_member"
    ADD COLUMN "status" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "collection_member"
    ADD COLUMN "accepted_at" TIMESTAMP(3);
ALTER TABLE "collection_member"
    RENAME COLUMN "added_at" TO "invited_at";

DROP INDEX IF EXISTS "collection_member_user_id_idx";
CREATE INDEX "collection_member_user_id_status_idx"
    ON "collection_member"("user_id", "status");
