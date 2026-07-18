-- CreateTable
CREATE TABLE "config_revision" (
    "id" TEXT NOT NULL,
    "config_id" TEXT NOT NULL,
    "editor_id" TEXT,
    "changes" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "config_revision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "config_revision_config_id_created_at_idx" ON "config_revision"("config_id", "created_at");

-- AddForeignKey
ALTER TABLE "config_revision" ADD CONSTRAINT "config_revision_config_id_fkey" FOREIGN KEY ("config_id") REFERENCES "config"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "config_revision" ADD CONSTRAINT "config_revision_editor_id_fkey" FOREIGN KEY ("editor_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

