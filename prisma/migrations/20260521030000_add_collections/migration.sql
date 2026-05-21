-- Collections: Pro users can group configs and share them with other Pro users.

CREATE TABLE "collection" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "collection_owner_id_idx" ON "collection"("owner_id");

ALTER TABLE "collection"
    ADD CONSTRAINT "collection_owner_id_fkey"
    FOREIGN KEY ("owner_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "collection_member" (
    "collection_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_member_pkey" PRIMARY KEY ("collection_id", "user_id")
);

CREATE INDEX "collection_member_user_id_idx" ON "collection_member"("user_id");

ALTER TABLE "collection_member"
    ADD CONSTRAINT "collection_member_collection_id_fkey"
    FOREIGN KEY ("collection_id") REFERENCES "collection"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "collection_member"
    ADD CONSTRAINT "collection_member_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- Configs can now belong to a collection. Nullable: NULL = personal config.
ALTER TABLE "config" ADD COLUMN "collection_id" TEXT;

CREATE INDEX "config_collection_id_idx" ON "config"("collection_id");

ALTER TABLE "config"
    ADD CONSTRAINT "config_collection_id_fkey"
    FOREIGN KEY ("collection_id") REFERENCES "collection"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
