-- Unguessable token for the public, read-only operation-guide share page.
-- null = sharing disabled.
ALTER TABLE "config" ADD COLUMN "share_token" TEXT;
CREATE UNIQUE INDEX "config_share_token_key" ON "config"("share_token");
