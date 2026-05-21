-- Track a pending email-change request: the NEW address the user wants to
-- switch to + a 6-digit confirmation code sent to that address. The user's
-- current email/login is unchanged until they confirm the code, so a typo'd
-- new email cannot lock anyone out. One row per user (PK on user_id) — a
-- second request replaces the first.

CREATE TABLE "pending_email_change" (
    "user_id" TEXT NOT NULL,
    "new_email" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pending_email_change_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "pending_email_change"
    ADD CONSTRAINT "pending_email_change_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
