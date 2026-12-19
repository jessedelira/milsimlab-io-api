-- Pro no longer expires: one purchase is a lifetime unlock. Replace the
-- term-expiry timestamp with a purchase timestamp (null = never bought Pro).

ALTER TABLE "user" ADD COLUMN "pro_purchased_at" TIMESTAMP(3);

-- Anyone with a running Pro term at cutover becomes lifetime Pro.
UPDATE "user"
SET "pro_purchased_at" = NOW()
WHERE "pro_expires_at" > NOW();

ALTER TABLE "user" DROP COLUMN "pro_expires_at";
