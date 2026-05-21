-- Track who last edited a config. For personal configs the editor is always
-- the owner; for collection configs, any Pro member can edit so creator and
-- last-editor can differ. Backfill existing rows with the original creator.

ALTER TABLE "config" ADD COLUMN "updated_by_id" TEXT;

UPDATE "config" SET "updated_by_id" = "user_id" WHERE "updated_by_id" IS NULL;

ALTER TABLE "config" ALTER COLUMN "updated_by_id" SET NOT NULL;

CREATE INDEX "config_updated_by_id_idx" ON "config"("updated_by_id");

ALTER TABLE "config"
    ADD CONSTRAINT "config_updated_by_id_fkey"
    FOREIGN KEY ("updated_by_id") REFERENCES "user"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
