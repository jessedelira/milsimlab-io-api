-- Drop name columns and add a required, unique email column.
-- Safe pre-deployment: assumes the `user` table is empty or contains only seed data.
-- If you have real data, back it up first and backfill `email` before running.

ALTER TABLE "user" DROP COLUMN "first_name";
ALTER TABLE "user" DROP COLUMN "last_name";
ALTER TABLE "user" ADD COLUMN "email" TEXT NOT NULL;

CREATE UNIQUE INDEX "user_email_key" ON "user"("email");
