-- Per-config image attachments. Bucket objects live in MinIO (dev) / Railway
-- Object Storage (prod); this table tracks metadata + ownership.

CREATE TABLE "config_asset" (
    "id" TEXT NOT NULL,
    "config_id" TEXT NOT NULL,
    "uploader_id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "config_asset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "config_asset_storage_key_key" ON "config_asset"("storage_key");
CREATE INDEX "config_asset_config_id_created_at_idx" ON "config_asset"("config_id", "created_at");

ALTER TABLE "config_asset"
    ADD CONSTRAINT "config_asset_config_id_fkey"
    FOREIGN KEY ("config_id") REFERENCES "config"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "config_asset"
    ADD CONSTRAINT "config_asset_uploader_id_fkey"
    FOREIGN KEY ("uploader_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
