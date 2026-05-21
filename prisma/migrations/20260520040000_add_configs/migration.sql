-- Per-user saved Reforger configs.

CREATE TABLE "config" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scenario_id" TEXT NOT NULL DEFAULT '',
    "max_players" INTEGER NOT NULL DEFAULT 0,
    "mod_count" INTEGER NOT NULL DEFAULT 0,
    "cross_platform" BOOLEAN NOT NULL DEFAULT false,
    "server_config" JSONB NOT NULL,
    "campaign_guide" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "config_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "config_user_id_status_idx" ON "config"("user_id", "status");
CREATE INDEX "config_user_id_name_idx" ON "config"("user_id", "name");

ALTER TABLE "config"
    ADD CONSTRAINT "config_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
