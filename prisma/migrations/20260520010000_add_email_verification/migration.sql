-- Add email verification: nullable timestamp on user + a codes table.

ALTER TABLE "user" ADD COLUMN "email_verified_at" TIMESTAMP(3);

CREATE TABLE "email_verification_code" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verification_code_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "email_verification_code_user_id_used_at_idx"
    ON "email_verification_code"("user_id", "used_at");

ALTER TABLE "email_verification_code"
    ADD CONSTRAINT "email_verification_code_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
